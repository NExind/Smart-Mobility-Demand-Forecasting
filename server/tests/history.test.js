const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { PredictionHistory } = require('../models/PredictionHistory');
const { User } = require('../models/User');
const {
  setupSuite,
  buildValidPredictionInput,
  buildMockMLResponse,
  createUserInDB,
  loginAs,
  ROLES
} = require('./testHelpers');

describe('Prediction History CRUD, Pagination, Filtering & Ownership', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('history');
  });

  after(async () => {
    await ctx.teardown();
  });

  beforeEach(async () => {
    await ctx.clearData();
  });

  it('supports create, retrieve newest-first, pagination, and filtering by date, profile, recommendation, and title', async () => {
    const operator = await createUserInDB({
      email: 'histop@example.com',
      role: ROLES.OPERATOR
    });
    const { agent } = await loginAs(ctx.app, operator.email);

    const scenarios = [
      {
        title: 'Winter Night Baseline',
        date: '2023-01-15',
        profile: 'Contextual demand profile 1',
        recommendation: 'Reduce excess bicycle availability',
        trips: 12.4
      },
      {
        title: 'Spring Peak (Morning)',
        date: '2023-05-15',
        profile: 'Contextual demand profile 4',
        recommendation: 'Increase bicycle availability',
        trips: 68.2
      },
      {
        title: 'Autumn Balanced Midday',
        date: '2023-10-12',
        profile: 'Contextual demand profile 2',
        recommendation: 'Maintain current bicycle availability',
        trips: 35.1
      }
    ];

    for (const s of scenarios) {
      ctx.mockML.setHandler(async (_req, res, payload) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify(
            buildMockMLResponse(payload, {
              predictedTrips: s.trips,
              demandProfile: s.profile,
              recommendation: s.recommendation
            })
          )
        );
      });

      const createRes = await agent
        .post('/api/predictions')
        .send(buildValidPredictionInput({ date: s.date, title: s.title }));
      assert.equal(createRes.status, 201);
      await new Promise((r) => setTimeout(r, 15));
    }

    // Newest-first sorting check
    const allRes = await agent.get('/api/predictions?page=1&limit=10');
    assert.equal(allRes.status, 200);
    assert.equal(allRes.body.data.length, 3);
    assert.equal(allRes.body.data[0].title, 'Autumn Balanced Midday');
    assert.equal(allRes.body.data[2].title, 'Winter Night Baseline');

    // Pagination check
    const page1 = await agent.get('/api/predictions?page=1&limit=2');
    const page2 = await agent.get('/api/predictions?page=2&limit=2');
    assert.equal(page1.body.data.length, 2);
    assert.equal(page1.body.pagination.total, 3);
    assert.equal(page1.body.pagination.totalPages, 2);
    assert.equal(page1.body.pagination.hasNextPage, true);
    assert.equal(page2.body.data.length, 1);
    assert.equal(page2.body.pagination.hasPrevPage, true);

    // Filter by date
    const byDate = await agent.get('/api/predictions?date=2023-05-15');
    assert.equal(byDate.body.data.length, 1);
    assert.equal(byDate.body.data[0].title, 'Spring Peak (Morning)');

    // Filter by demandProfile
    const byProfile = await agent.get(
      '/api/predictions?demandProfile=' + encodeURIComponent('Contextual demand profile 1')
    );
    assert.equal(byProfile.body.data.length, 1);
    assert.equal(byProfile.body.data[0].title, 'Winter Night Baseline');

    // Filter by recommendation
    const byRec = await agent.get(
      '/api/predictions?recommendation=' + encodeURIComponent('Increase bicycle availability')
    );
    assert.equal(byRec.body.data.length, 1);
    assert.equal(byRec.body.data[0].title, 'Spring Peak (Morning)');

    // Title search with regex special parentheses
    const bySearch = await agent.get('/api/predictions?search=' + encodeURIComponent('(Morning)'));
    assert.equal(bySearch.status, 200);
    assert.equal(bySearch.body.data.length, 1);
    assert.equal(bySearch.body.data[0].title, 'Spring Peak (Morning)');
  });

  it('updates title and notes via PATCH while blocking changes to input or response', async () => {
    const operator = await createUserInDB({
      email: 'patchop@example.com',
      role: ROLES.OPERATOR
    });
    const { agent } = await loginAs(ctx.app, operator.email);

    const createRes = await agent
      .post('/api/predictions')
      .send({ ...buildValidPredictionInput(), title: 'Original Title', notes: 'Original Notes' });
    const recordId = createRes.body.data.prediction.id;

    // Attempt mutating immutable ML fields
    const mutateInput = await agent
      .patch(`/api/predictions/${recordId}`)
      .send({ title: 'New', input: { date: '2024-01-01' } });
    assert.equal(mutateInput.status, 400);

    const mutateResponse = await agent
      .patch(`/api/predictions/${recordId}`)
      .send({ response: { prediction: { predicted_hourly_bicycle_trips: 999 } } });
    assert.equal(mutateResponse.status, 400);

    // Valid title & notes update
    const patchRes = await agent
      .patch(`/api/predictions/${recordId}`)
      .send({ title: 'Updated Shift Title', notes: 'Dispatched 4 extra bikes' });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.prediction.title, 'Updated Shift Title');
    assert.equal(patchRes.body.data.prediction.notes, 'Dispatched 4 extra bikes');
    assert.equal(patchRes.body.data.prediction.response.prediction.predicted_hourly_bicycle_trips, 53.48);
  });

  it('deletes a single history record without affecting user account or sibling records', async () => {
    const operator = await createUserInDB({
      email: 'delop@example.com',
      role: ROLES.OPERATOR
    });
    const { agent } = await loginAs(ctx.app, operator.email);

    const r1 = await agent.post('/api/predictions').send({ ...buildValidPredictionInput(), title: 'Keep' });
    const r2 = await agent.post('/api/predictions').send({ ...buildValidPredictionInput(), title: 'Delete Me' });

    const delRes = await agent.delete(`/api/predictions/${r2.body.data.prediction.id}`);
    assert.equal(delRes.status, 200);

    const remaining = await agent.get('/api/predictions');
    assert.equal(remaining.body.data.length, 1);
    assert.equal(remaining.body.data[0].id, r1.body.data.prediction.id);

    const stillUser = await User.findById(operator._id);
    assert.ok(stillUser);
  });

  it('blocks accessing, updating, or deleting another user record and handles invalid/missing IDs', async () => {
    const owner = await createUserInDB({ email: 'owner@example.com', role: ROLES.OPERATOR });
    const other = await createUserInDB({ email: 'other@example.com', role: ROLES.OPERATOR });

    const { agent: ownerAgent } = await loginAs(ctx.app, owner.email);
    const { agent: otherAgent } = await loginAs(ctx.app, other.email);

    const created = await ownerAgent.post('/api/predictions').send(buildValidPredictionInput());
    const ownerId = created.body.data.prediction.id;

    // Cross-user isolation
    assert.equal((await otherAgent.get('/api/predictions')).body.data.length, 0);
    assert.equal((await otherAgent.get(`/api/predictions/${ownerId}`)).status, 403);
    assert.equal((await otherAgent.patch(`/api/predictions/${ownerId}`).send({ title: 'Hacked' })).status, 403);
    assert.equal((await otherAgent.delete(`/api/predictions/${ownerId}`)).status, 403);

    // Ensure record still exists untouched
    assert.ok(await PredictionHistory.findById(ownerId));

    // Invalid IDs (short string + 12-char non-hex edge case)
    assert.equal((await ownerAgent.get('/api/predictions/not-valid-id')).status, 400);
    assert.equal((await ownerAgent.get('/api/predictions/invalid12byt')).status, 400);
    assert.equal((await ownerAgent.patch('/api/predictions/bad-id').send({ title: 'x' })).status, 400);
    assert.equal((await ownerAgent.delete('/api/predictions/bad-id')).status, 400);

    // Valid ObjectId that does not exist
    const missingId = new mongoose.Types.ObjectId().toString();
    assert.equal((await ownerAgent.get(`/api/predictions/${missingId}`)).status, 404);
  });
});
