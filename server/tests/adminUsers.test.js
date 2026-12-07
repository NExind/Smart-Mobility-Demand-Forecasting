const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const {
  setupSuite,
  buildValidPredictionInput,
  createUserInDB,
  ROLES
} = require('./testHelpers');

describe('Admin User Management API (Create, Edit, Deactivate, Reactivate & History Retention)', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('admin_users');
  });

  after(async () => {
    if (ctx) await ctx.teardown();
  });

  beforeEach(async () => {
    await ctx.clearData();
  });

  it('allows Admin to create, search, filter, edit, deactivate, and reactivate users without passwords', async () => {
    const admin = await createUserInDB({ name: 'Main Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    // Create user via Admin API
    const createRes = await request(ctx.app).post('/api/admin/users').send({
      name: 'Alex Planner',
      email: 'Alex@Example.com',
      role: ROLES.OPERATOR,
      isActive: true
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.user.email, 'alex@example.com');
    assert.equal(createRes.body.data.user.role, ROLES.OPERATOR);
    assert.equal(createRes.body.data.user.isActive, true);

    const createdUserId = createRes.body.data.user.id;

    // Duplicate email rejected with 409
    const dupRes = await request(ctx.app).post('/api/admin/users').send({
      name: 'Duplicate',
      email: 'ALEX@example.com',
      role: ROLES.RIDER
    });
    assert.equal(dupRes.status, 409);

    // Edit user information (name, email, role)
    const editRes = await request(ctx.app).patch(`/api/admin/users/${createdUserId}`).send({
      name: 'Alex Senior Planner',
      email: 'alex.senior@example.com',
      role: ROLES.RIDER
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.body.data.user.name, 'Alex Senior Planner');
    assert.equal(editRes.body.data.user.email, 'alex.senior@example.com');
    assert.equal(editRes.body.data.user.role, ROLES.RIDER);

    // Deactivate user account
    const deactRes = await request(ctx.app)
      .patch(`/api/admin/users/${createdUserId}/status`)
      .send({ isActive: false });
    assert.equal(deactRes.status, 200);
    assert.equal(deactRes.body.data.user.isActive, false);

    // Filter deactivated users
    const filteredDeact = await request(ctx.app).get('/api/admin/users?isActive=false');
    assert.equal(filteredDeact.status, 200);
    assert.equal(filteredDeact.body.data.length, 1);
    assert.equal(filteredDeact.body.data[0].id, createdUserId);

    // Reactivate user account
    const reactRes = await request(ctx.app)
      .patch(`/api/admin/users/${createdUserId}/status`)
      .send({ isActive: true });
    assert.equal(reactRes.status, 200);
    assert.equal(reactRes.body.data.user.isActive, true);

    // Search users
    const searchRes = await request(ctx.app).get('/api/admin/users?search=Senior');
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.data.length, 1);
    assert.equal(searchRes.body.data[0].id, createdUserId);

    // Protect last active Admin against demotion or deactivation
    const demoteLastAdmin = await request(ctx.app)
      .patch(`/api/admin/users/${admin.id}/role`)
      .send({ role: ROLES.OPERATOR });
    assert.equal(demoteLastAdmin.status, 400);

    const deactLastAdmin = await request(ctx.app)
      .patch(`/api/admin/users/${admin.id}/status`)
      .send({ isActive: false });
    assert.equal(deactLastAdmin.status, 400);
  });

  it('preserves historical predictions when their owning user is deactivated', async () => {
    await createUserInDB({ name: 'Main Admin', email: 'admin2@example.com', role: ROLES.ADMIN });
    const op = await createUserInDB({ name: 'Field Op', email: 'fieldop@example.com', role: ROLES.OPERATOR });

    const predRes = await request(ctx.app).post('/api/predictions').send({
      ...buildValidPredictionInput(),
      userId: op.id,
      title: 'Pre-deactivation Run'
    });
    assert.equal(predRes.status, 201);
    const recordId = predRes.body.data.prediction.id;

    // Deactivate owner
    const deactRes = await request(ctx.app)
      .patch(`/api/admin/users/${op.id}/status`)
      .send({ isActive: false });
    assert.equal(deactRes.status, 200);

    // Historical prediction must still exist and remain readable with creator status
    const fetched = await request(ctx.app).get(`/api/predictions/${recordId}`);
    assert.equal(fetched.status, 200);
    assert.equal(fetched.body.data.prediction.title, 'Pre-deactivation Run');
    assert.equal(fetched.body.data.prediction.createdBy.email, 'fieldop@example.com');
    assert.equal(fetched.body.data.prediction.createdBy.isActive, false);

    // Deactivated user cannot receive new prediction assignments
    const blockedAssign = await request(ctx.app).post('/api/predictions').send({
      ...buildValidPredictionInput(),
      userId: op.id
    });
    assert.equal(blockedAssign.status, 400);
  });

  it('rejects cross-origin state-changing Admin requests via same-origin guard', async () => {
    const res = await request(ctx.app)
      .post('/api/admin/users')
      .set('Origin', 'https://malicious.example')
      .send({ name: 'Blocked', email: 'blocked@example.com', role: ROLES.RIDER });
    assert.equal(res.status, 403);
  });
});
