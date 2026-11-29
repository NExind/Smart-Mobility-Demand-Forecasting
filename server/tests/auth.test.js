const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { setupSuite, createUserInDB, loginAs, ROLES } = require('./testHelpers');

describe('Authentication & Security API', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('auth');
  });

  after(async () => {
    await ctx.teardown();
  });

  beforeEach(async () => {
    await ctx.clearData();
  });

  it('registers a new Rider account with HTTP-only cookie and omits passwordHash', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/register')
      .send({
        name: 'Alice Rider',
        email: 'Alice@Example.com',
        password: 'StrongPassword123!'
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.user.email, 'alice@example.com');
    assert.equal(res.body.data.user.role, ROLES.RIDER);
    assert.equal(res.body.data.user.isActive, true);
    assert.equal(res.body.data.user.passwordHash, undefined);

    const setCookie = res.headers['set-cookie'] || [];
    assert.ok(setCookie.some((c) => c.startsWith('sm_auth_token=') && c.includes('HttpOnly')));
  });

  it('prevents duplicate email registration', async () => {
    await createUserInDB({ email: 'dup@example.com', role: ROLES.RIDER });

    const res = await request(ctx.app)
      .post('/api/auth/register')
      .send({
        name: 'Duplicate User',
        email: 'DUP@example.com',
        password: 'StrongPassword123!'
      });

    assert.equal(res.status, 409);
    assert.equal(res.body.success, false);
  });

  it('blocks self-assignment of privileged roles on public registration', async () => {
    const adminAttempt = await request(ctx.app)
      .post('/api/auth/register')
      .send({
        name: 'Attacker',
        email: 'attacker@example.com',
        password: 'StrongPassword123!',
        role: 'Admin'
      });

    assert.equal(adminAttempt.status, 403);

    const operatorAttempt = await request(ctx.app)
      .post('/api/auth/register')
      .send({
        name: 'Attacker2',
        email: 'attacker2@example.com',
        password: 'StrongPassword123!',
        role: 'Operator'
      });

    assert.equal(operatorAttempt.status, 403);
  });

  it('logs in active user, persists cookie across /api/auth/me, and logs out cleanly', async () => {
    await createUserInDB({
      name: 'Bob Operator',
      email: 'bob@example.com',
      password: 'ValidPassword123!',
      role: ROLES.OPERATOR
    });

    const { agent, res: loginRes } = await loginAs(ctx.app, 'bob@example.com', 'ValidPassword123!');
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.data.user.role, ROLES.OPERATOR);
    assert.equal(loginRes.body.data.user.passwordHash, undefined);

    const meRes = await agent.get('/api/auth/me');
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.email, 'bob@example.com');

    const logoutRes = await agent.post('/api/auth/logout');
    assert.equal(logoutRes.status, 200);

    const afterLogoutMe = await agent.get('/api/auth/me');
    assert.equal(afterLogoutMe.status, 401);
  });

  it('rejects invalid credentials cleanly', async () => {
    await createUserInDB({
      email: 'user@example.com',
      password: 'RightPassword123!',
      role: ROLES.OPERATOR
    });

    const badPass = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'WrongPassword!' });

    assert.equal(badPass.status, 401);
    assert.equal(badPass.body.success, false);

    const unknownUser = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'RightPassword123!' });

    assert.equal(unknownUser.status, 401);
  });

  it('blocks inactive account login and immediately revokes active cookie sessions upon deactivation', async () => {
    const inactiveUser = await createUserInDB({
      email: 'inactive@example.com',
      password: 'Password123!',
      role: ROLES.OPERATOR,
      isActive: false
    });

    const blockedLogin = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: inactiveUser.email, password: 'Password123!' });

    assert.equal(blockedLogin.status, 403);

    const activeUser = await createUserInDB({
      email: 'revoked@example.com',
      password: 'Password123!',
      role: ROLES.OPERATOR,
      isActive: true
    });

    const { agent } = await loginAs(ctx.app, activeUser.email, 'Password123!');
    assert.equal((await agent.get('/api/auth/me')).status, 200);

    activeUser.isActive = false;
    await activeUser.save();

    const revokedMe = await agent.get('/api/auth/me');
    assert.equal(revokedMe.status, 403);
  });

  it('rejects unauthenticated requests to protected endpoints', async () => {
    const res = await request(ctx.app).get('/api/auth/me');
    assert.equal(res.status, 401);
  });

  it('rejects cross-origin state-changing requests via same-origin protection', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', 'https://malicious.example')
      .send({ email: 'any@example.com', password: 'Password123!' });

    assert.equal(res.status, 403);
  });

  it('rate-limits repeated login requests cleanly', async () => {
    const { createApp } = require('../app');
    process.env.LOGIN_RATE_LIMIT_MAX = '2';
    const limitedApp = createApp();

    const r1 = await request(limitedApp)
      .post('/api/auth/login')
      .send({ email: 'x@example.com', password: 'Password123!' });
    const r2 = await request(limitedApp)
      .post('/api/auth/login')
      .send({ email: 'x@example.com', password: 'Password123!' });
    const r3 = await request(limitedApp)
      .post('/api/auth/login')
      .send({ email: 'x@example.com', password: 'Password123!' });

    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
    assert.equal(r3.status, 429);
    assert.equal(r3.body.error.code, 'RATE_LIMITED');
  });

  it('updates own display name and password via PATCH /api/auth/me without allowing role change', async () => {
    await createUserInDB({
      name: 'Original Name',
      email: 'profile@example.com',
      password: 'OldPassword123!',
      role: ROLES.RIDER
    });

    const { agent } = await loginAs(ctx.app, 'profile@example.com', 'OldPassword123!');

    const blockedRoleEdit = await agent
      .patch('/api/auth/me')
      .send({ name: 'New Name', role: 'Admin' });
    assert.equal(blockedRoleEdit.status, 400);

    const updateRes = await agent
      .patch('/api/auth/me')
      .send({
        name: 'Updated Name',
        currentPassword: 'OldPassword123!',
        newPassword: 'NewStrongPassword123!'
      });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.user.name, 'Updated Name');
    assert.equal(updateRes.body.data.user.role, ROLES.RIDER);

    const relogin = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: 'profile@example.com', password: 'NewStrongPassword123!' });
    assert.equal(relogin.status, 200);
  });
});
