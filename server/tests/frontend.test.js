const fs = require('fs');
const path = require('path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { setupSuite } = require('./testHelpers');
const coordUtils = require('../../client/js/coordinateUtils');

describe('Admin Dashboard Frontend, Leaflet Map & Removed Auth Routes', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('frontend');
  });

  after(async () => {
    if (ctx) await ctx.teardown();
  });

  const expectedAdminPages = [
    '/',
    '/dashboard',
    '/predict',
    '/results',
    '/history',
    '/prediction-details',
    '/predictions/1',
    '/admin/users'
  ];

  it('serves Admin Dashboard directly without login page and includes Leaflet tile CSP', async () => {
    for (const pageRoute of expectedAdminPages) {
      const res = await request(ctx.app).get(pageRoute);
      assert.equal(res.status, 200, `Expected 200 for ${pageRoute}`);
      assert.match(res.headers['content-type'], /text\/html/);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
      assert.match(res.headers['content-security-policy'], /tile\.openstreetmap\.org/);
    }
  });

  it('removes public auth and Rider routes cleanly', async () => {
    for (const removedPage of ['/login', '/register', '/account', '/rider']) {
      const res = await request(ctx.app).get(removedPage);
      assert.equal(res.status, 404, `Expected 404 for removed page ${removedPage}`);
    }

    for (const removedApi of [
      ['post', '/api/auth/login'],
      ['post', '/api/auth/register'],
      ['get', '/api/auth/me'],
      ['get', '/api/rider/insights']
    ]) {
      const res = await request(ctx.app)[removedApi[0]](removedApi[1]);
      assert.equal(res.status, 404, `Expected 404 for removed API ${removedApi[1]}`);
    }
  });

  it('serves self-hosted Leaflet assets, frontend JS, and map controls cleanly', async () => {
    const assets = [
      '/vendor/leaflet/leaflet.css',
      '/vendor/leaflet/leaflet.js',
      '/vendor/leaflet/images/marker-icon.png',
      '/css/styles.css',
      '/js/coordinateUtils.js',
      '/js/api.js',
      '/js/layout.js',
      '/js/pages/dashboard.js',
      '/js/pages/predict.js',
      '/js/pages/results.js',
      '/js/pages/history.js',
      '/js/pages/prediction-details.js',
      '/js/pages/admin-users.js'
    ];

    for (const assetPath of assets) {
      const res = await request(ctx.app).get(assetPath);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
    }

    const predictHtml = fs.readFileSync(
      path.resolve(__dirname, '..', '..', 'client', 'predict.html'),
      'utf8'
    );
    const predictJs = fs.readFileSync(
      path.resolve(__dirname, '..', '..', 'client', 'js', 'pages', 'predict.js'),
      'utf8'
    );

    assert.match(predictHtml, /id="prediction-map"/);
    assert.match(predictHtml, /id="latitude"/);
    assert.match(predictHtml, /id="longitude"/);
    assert.match(predictHtml, /id="map-model-notice"/);
    assert.match(predictHtml, /\/vendor\/leaflet\/leaflet\.js/);
    assert.match(predictJs, /tile\.openstreetmap\.org/);
    assert.match(predictJs, /OpenStreetMap/);
  });

  it('validates map and manual coordinate inputs accurately in client coordinateUtils', () => {
    assert.deepEqual(coordUtils.parseCoordinatePair('', ''), {
      valid: true,
      empty: true,
      latitude: null,
      longitude: null
    });

    assert.deepEqual(coordUtils.parseCoordinatePair('17.3850', '78.4867'), {
      valid: true,
      empty: false,
      latitude: 17.385,
      longitude: 78.4867
    });

    // Requires both values if one is entered
    assert.equal(coordUtils.parseCoordinatePair('17.3850', '').valid, false);
    assert.equal(coordUtils.parseCoordinatePair('', '78.4867').valid, false);

    // Out-of-range coordinates rejected
    assert.equal(coordUtils.parseCoordinatePair('91', '78.4867').valid, false);
    assert.equal(coordUtils.parseCoordinatePair('-90.1', '78.4867').valid, false);
    assert.equal(coordUtils.parseCoordinatePair('17.3850', '181').valid, false);
    assert.equal(coordUtils.parseCoordinatePair('17.3850', '-180.5').valid, false);
    assert.equal(coordUtils.parseCoordinatePair('abc', '78.4867').valid, false);
  });
});
