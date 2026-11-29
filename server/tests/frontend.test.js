const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { setupSuite } = require('./testHelpers');

describe('Vanilla Frontend Routes & Static Assets', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('frontend');
  });

  after(async () => {
    await ctx.teardown();
  });

  const expectedPages = [
    '/login',
    '/register',
    '/',
    '/dashboard',
    '/predict',
    '/results',
    '/history',
    '/prediction-details',
    '/predictions/507f1f77bcf86cd799439011',
    '/account',
    '/rider',
    '/admin/users'
  ];

  it('serves all 10 frontend HTML pages with security headers', async () => {
    for (const pageRoute of expectedPages) {
      const res = await request(ctx.app).get(pageRoute);
      assert.equal(res.status, 200, `Expected 200 for ${pageRoute}`);
      assert.match(res.headers['content-type'], /text\/html/);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.ok(res.headers['content-security-policy']);
    }
  });

  it('serves shared stylesheet and frontend JS assets', async () => {
    const assets = [
      '/css/styles.css',
      '/js/api.js',
      '/js/layout.js',
      '/js/pages/login.js',
      '/js/pages/register.js',
      '/js/pages/dashboard.js',
      '/js/pages/predict.js',
      '/js/pages/results.js',
      '/js/pages/history.js',
      '/js/pages/prediction-details.js',
      '/js/pages/account.js',
      '/js/pages/rider.js',
      '/js/pages/admin-users.js'
    ];

    for (const assetPath of assets) {
      const res = await request(ctx.app).get(assetPath);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
    }
  });

  it('returns 404 JSON for unknown /api routes', async () => {
    const res = await request(ctx.app).get('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
  });
});
