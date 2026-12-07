const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { User, ROLES } = require('../models/User');
const {
  setupSuite,
  buildValidPredictionInput,
  buildMockMLResponse,
  createUserInDB
} = require('./testHelpers');

describe('Prediction History CRUD, Pagination, Filtering & Dashboard Summary', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('history');
  });

  after(async () => {
    if (ctx) await ctx.teardown();
  });

  beforeEach(async () => {
    await ctx.clearData();
  });

  it('supports create, retrieve newest-first, pagination, and filtering by date, profile, recommendation, and title', async () => {
    const admin = await createUserInDB({
      name: 'Main Admin',
      email: 'histadmin@example.com',
      role: ROLES.ADMIN
    });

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

      const createRes = await request(ctx.app)
        .post('/api/predictions')
        .send(buildValidPredictionInput({ date: s.date, title: s.title, userId: admin.id }));
      assert.equal(createRes.status, 201);
      await new Promise((r) => setTimeout(r, 15));
    }

    // Dashboard summary aggregates
    const sumRes = await request(ctx.app).get('/api/predictions/dashboard-summary');
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.body.data.summary.totalPredictions, 3);
    assert.equal(sumRes.body.data.summary.peakPredictedDemand, 68.2);
    assert.equal(sumRes.body.data.summary.increaseRecommendations, 1);
    assert.equal(sumRes.body.data.usersSummary.totalUsers, 1);

    // Newest-first sorting check
    const allRes = await request(ctx.app).get('/api/predictions?page=1&limit=10');
    assert.equal(allRes.status, 200);
    assert.equal(allRes.body.data.length, 3);
    assert.equal(allRes.body.data[0].title, 'Autumn Balanced Midday');
    assert.equal(allRes.body.data[2].title, 'Winter Night Baseline');

    // Pagination check
    const page1 = await request(ctx.app).get('/api/predictions?page=1&limit=2');
    const page2 = await request(ctx.app).get('/api/predictions?page=2&limit=2');
    assert.equal(page1.body.data.length, 2);
    assert.equal(page1.body.pagination.total, 3);
    assert.equal(page1.body.pagination.totalPages, 2);
    assert.equal(page1.body.pagination.hasNextPage, true);
    assert.equal(page2.body.data.length, 1);
    assert.equal(page2.body.pagination.hasPrevPage, true);

    // Filter by date
    const byDate = await request(ctx.app).get('/api/predictions?date=2023-05-15');
    assert.equal(byDate.body.data.length, 1);
    assert.equal(byDate.body.data[0].title, 'Spring Peak (Morning)');

    // Filter by demandProfile
    const byProfile = await request(ctx.app).get(
      '/api/predictions?demandProfile=' + encodeURIComponent('Contextual demand profile 1')
    );
    assert.equal(byProfile.body.data.length, 1);
    assert.equal(byProfile.body.data[0].title, 'Winter Night Baseline');

    // Filter by recommendation
    const byRec = await request(ctx.app).get(
      '/api/predictions?recommendation=' + encodeURIComponent('Increase bicycle availability')
    );
    assert.equal(byRec.body.data.length, 1);
    assert.equal(byRec.body.data[0].title, 'Spring Peak (Morning)');

    // Title search with LIKE special characters / parentheses
    const bySearch = await request(ctx.app).get(
      '/api/predictions?search=' + encodeURIComponent('(Morning)')
    );
    assert.equal(bySearch.status, 200);
    assert.equal(bySearch.body.data.length, 1);
    assert.equal(bySearch.body.data[0].title, 'Spring Peak (Morning)');
  });

  it('updates title and notes via PATCH while blocking changes to input or response', async () => {
    await createUserInDB({ email: 'patchadmin@example.com', role: ROLES.ADMIN });

    const createRes = await request(ctx.app)
      .post('/api/predictions')
      .send({ ...buildValidPredictionInput(), title: 'Original Title', notes: 'Original Notes' });
    const recordId = createRes.body.data.prediction.id;

    // Attempt mutating immutable ML fields
    const mutateInput = await request(ctx.app)
      .patch(`/api/predictions/${recordId}`)
      .send({ title: 'New', input: { date: '2024-01-01' } });
    assert.equal(mutateInput.status, 400);

    const mutateResponse = await request(ctx.app)
      .patch(`/api/predictions/${recordId}`)
      .send({ response: { prediction: { predicted_hourly_bicycle_trips: 999 } } });
    assert.equal(mutateResponse.status, 400);

    // Valid title & notes update
    const patchRes = await request(ctx.app)
      .patch(`/api/predictions/${recordId}`)
      .send({ title: 'Updated Shift Title', notes: 'Dispatched 4 extra bikes' });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.prediction.title, 'Updated Shift Title');
    assert.equal(patchRes.body.data.prediction.notes, 'Dispatched 4 extra bikes');
    assert.equal(patchRes.body.data.prediction.response.prediction.predicted_hourly_bicycle_trips, 53.48);
  });

  it('deletes a single history record without affecting user account or sibling records, and validates IDs', async () => {
    const admin = await createUserInDB({ email: 'deladmin@example.com', role: ROLES.ADMIN });

    const r1 = await request(ctx.app)
      .post('/api/predictions')
      .send({ ...buildValidPredictionInput(), title: 'Keep' });
    const r2 = await request(ctx.app)
      .post('/api/predictions')
      .send({ ...buildValidPredictionInput(), title: 'Delete Me' });

    const delRes = await request(ctx.app).delete(`/api/predictions/${r2.body.data.prediction.id}`);
    assert.equal(delRes.status, 200);

    const remaining = await request(ctx.app).get('/api/predictions');
    assert.equal(remaining.body.data.length, 1);
    assert.equal(remaining.body.data[0].id, r1.body.data.prediction.id);

    const stillUser = await User.findById(admin.id);
    assert.ok(stillUser);

    // Invalid and missing integer IDs
    assert.equal((await request(ctx.app).get('/api/predictions/not-valid-id')).status, 400);
    assert.equal((await request(ctx.app).get('/api/predictions/0')).status, 400);
    assert.equal((await request(ctx.app).patch('/api/predictions/bad-id').send({ title: 'x' })).status, 400);
    assert.equal((await request(ctx.app).delete('/api/predictions/bad-id')).status, 400);
    assert.equal((await request(ctx.app).get('/api/predictions/99999999')).status, 404);
  });
});
