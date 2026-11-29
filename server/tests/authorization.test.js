const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  setupSuite,
  buildValidPredictionInput,
  createUserInDB,
  loginAs,
  ROLES
} = require('./testHelpers');

describe('Role-Based Authorization (Admin, Operator, Rider)', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('rbac');
  });

  after(async () => {
    await ctx.teardown();
  });

  beforeEach(async () => {
    await ctx.clearData();
  });

  it('allows Operator operational prediction access while blocking Admin routes', async () => {
    const operator = await createUserInDB({ email: 'op@example.com', role: ROLES.OPERATOR });
    const { agent } = await loginAs(ctx.app, operator.email);

    assert.equal((await agent.post('/api/predictions').send(buildValidPredictionInput())).status, 201);
    assert.equal((await agent.get('/api/predictions')).status, 200);
    assert.equal((await agent.get('/api/predictions/dashboard-summary')).status, 200);
    assert.equal((await agent.get('/api/rider/insights')).status, 200);

    // Operator cannot access Admin endpoints
    assert.equal((await agent.get('/api/admin/users')).status, 403);
    assert.equal(
      (await agent.patch(`/api/admin/users/${operator._id}/role`).send({ role: ROLES.ADMIN })).status,
      403
    );
  });

  it('restricts Rider to simplified rider insights/estimates and blocks Operator and Admin routes', async () => {
    const operator = await createUserInDB({ email: 'op_seed@example.com', role: ROLES.OPERATOR });
    const rider = await createUserInDB({ email: 'rider@example.com', role: ROLES.RIDER });

    const { agent: opAgent } = await loginAs(ctx.app, operator.email);
    const created = await opAgent
      .post('/api/predictions')
      .send({ ...buildValidPredictionInput(), title: 'Confidential Op Title', notes: 'Internal note' });
    const opRecordId = created.body.data.prediction.id;

    const { agent: riderAgent } = await loginAs(ctx.app, rider.email);

    // Rider allowed routes
    const insightsRes = await riderAgent.get('/api/rider/insights');
    assert.equal(insightsRes.status, 200);
    assert.equal(insightsRes.body.data.hasData, true);
    assert.equal(insightsRes.body.data.latestForecast.title, undefined);
    assert.equal(insightsRes.body.data.latestForecast.capacity, undefined);

    const estimateRes = await riderAgent.post('/api/rider/estimate').send(buildValidPredictionInput());
    assert.equal(estimateRes.status, 200);
    assert.ok(estimateRes.body.data.forecast.demand);
    assert.ok(Array.isArray(estimateRes.body.data.forecast.station_estimates));

    // Rider forbidden from ALL Operator & Admin functionality
    assert.equal((await riderAgent.post('/api/predictions').send(buildValidPredictionInput())).status, 403);
    assert.equal((await riderAgent.get('/api/predictions')).status, 403);
    assert.equal((await riderAgent.get('/api/predictions/dashboard-summary')).status, 403);
    assert.equal((await riderAgent.get(`/api/predictions/${opRecordId}`)).status, 403);
    assert.equal((await riderAgent.patch(`/api/predictions/${opRecordId}`).send({ title: 'X' })).status, 403);
    assert.equal((await riderAgent.delete(`/api/predictions/${opRecordId}`)).status, 403);
    assert.equal((await riderAgent.get('/api/admin/users')).status, 403);
    assert.equal(
      (await riderAgent.patch(`/api/admin/users/${rider._id}/role`).send({ role: ROLES.OPERATOR })).status,
      403
    );
  });

  it('grants Admin system-wide prediction visibility and user management with self-protection guards', async () => {
    const admin = await createUserInDB({ email: 'admin@example.com', role: ROLES.ADMIN });
    const opA = await createUserInDB({ email: 'opa@example.com', role: ROLES.OPERATOR });
    const opB = await createUserInDB({ email: 'opb@example.com', role: ROLES.OPERATOR });
    const rider = await createUserInDB({ email: 'rider2@example.com', role: ROLES.RIDER });

    const { agent: opAAgent } = await loginAs(ctx.app, opA.email);
    const { agent: opBAgent } = await loginAs(ctx.app, opB.email);
    await opAAgent.post('/api/predictions').send({ ...buildValidPredictionInput(), title: 'Op A Run' });
    await opBAgent.post('/api/predictions').send({ ...buildValidPredictionInput(), title: 'Op B Run' });

    const { agent: adminAgent } = await loginAs(ctx.app, admin.email);

    // Admin views system-wide predictions across operators
    const allPredictions = await adminAgent.get('/api/predictions');
    assert.equal(allPredictions.status, 200);
    assert.equal(allPredictions.body.data.length, 2);

    // Admin manages users
    const usersRes = await adminAgent.get('/api/admin/users');
    assert.equal(usersRes.status, 200);
    assert.equal(usersRes.body.data.length, 4);
    assert.ok(usersRes.body.data.every((u) => u.passwordHash === undefined));

    // Promote Rider -> Operator
    const promoteRes = await adminAgent
      .patch(`/api/admin/users/${rider._id}/role`)
      .send({ role: ROLES.OPERATOR });
    assert.equal(promoteRes.status, 200);
    assert.equal(promoteRes.body.data.user.role, ROLES.OPERATOR);

    // Deactivate Operator B
    const deactivateRes = await adminAgent
      .patch(`/api/admin/users/${opB._id}/status`)
      .send({ isActive: false });
    assert.equal(deactivateRes.status, 200);
    assert.equal(deactivateRes.body.data.user.isActive, false);

    // Operator B active session is now blocked
    assert.equal((await opBAgent.get('/api/auth/me')).status, 403);

    // Admin cannot demote or deactivate themselves
    assert.equal(
      (await adminAgent.patch(`/api/admin/users/${admin._id}/role`).send({ role: ROLES.OPERATOR })).status,
      400
    );
    assert.equal(
      (await adminAgent.patch(`/api/admin/users/${admin._id}/status`).send({ isActive: false })).status,
      400
    );
  });
});
