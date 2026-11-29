const fs = require('fs');
const path = require('path');
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { config, validateEnv } = require('../config/env');
const { PredictionHistory } = require('../models/PredictionHistory');
const {
  setupSuite,
  buildValidPredictionInput,
  buildMockMLResponse,
  createUserInDB,
  loginAs,
  ROLES
} = require('./testHelpers');

describe('Service-to-Service ML Authentication & Production Env Guards', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('mlauth');
  });

  after(async () => {
    await ctx.teardown();
  });

  beforeEach(async () => {
    await ctx.clearData();
    process.env.NODE_ENV = 'test';
  });

  it('sends X-ML-Service-Token header when ML_SERVICE_TOKEN is set and succeeds with valid token', async () => {
    const sharedSecret = 'super-secret-ml-token-value-1234567890';
    process.env.ML_SERVICE_TOKEN = sharedSecret;

    ctx.mockML.setHandler(async (req, res, payload) => {
      if (req.url === '/predict') {
        const headerToken = req.headers['x-ml-service-token'];
        if (headerToken !== sharedSecret) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ detail: 'Invalid service authentication token.' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(buildMockMLResponse(payload)));
      }
    });

    const operator = await createUserInDB({ email: 'mlop1@example.com', role: ROLES.OPERATOR });
    const { agent } = await loginAs(ctx.app, operator.email);

    const res = await agent.post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(res.status, 201);
    assert.equal(ctx.mockML.getLastHeaders()['x-ml-service-token'], sharedSecret);

    const rider = await createUserInDB({ email: 'mlrider@example.com', role: ROLES.RIDER });
    const { agent: riderAgent } = await loginAs(ctx.app, rider.email);
    const riderRes = await riderAgent.post('/api/rider/estimate').send(buildValidPredictionInput());
    assert.equal(riderRes.status, 200);
    assert.equal(ctx.mockML.getLastHeaders()['x-ml-service-token'], sharedSecret);
  });

  it('handles 401/403 token rejection cleanly without persisting or leaking the token', async () => {
    const secret = 'node-wrong-secret-token-should-not-leak';
    process.env.ML_SERVICE_TOKEN = secret;

    ctx.mockML.setHandler(async (req, res) => {
      if (req.url === '/predict') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ detail: 'Invalid service authentication token.' }));
      }
    });

    const operator = await createUserInDB({ email: 'mlop2@example.com', role: ROLES.OPERATOR });
    const { agent } = await loginAs(ctx.app, operator.email);

    const res = await agent.post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(res.status, 502);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.message, 'ML service authentication failed');
    assert.equal(JSON.stringify(res.body).includes(secret), false);
    assert.equal(await PredictionHistory.countDocuments({}), 0);
  });

  it('fails closed in production if ML_SERVICE_TOKEN is missing before contacting ML service', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    delete process.env.ML_SERVICE_TOKEN;
    process.env.NODE_ENV = 'production';

    try {
      const operator = await createUserInDB({ email: 'mlop3@example.com', role: ROLES.OPERATOR });
      const { agent } = await loginAs(ctx.app, operator.email);

      const res = await agent.post('/api/predictions').send(buildValidPredictionInput());
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, 'ML_SERVICE_UNAVAILABLE');
      assert.equal(ctx.mockML.getLastPayload(), null);
      assert.equal(await PredictionHistory.countDocuments({}), 0);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });

  it('keeps /api/health usable without sending protected token and reflects ML degraded auth state', async () => {
    process.env.ML_SERVICE_TOKEN = 'another-strong-token-must-not-appear-in-health';

    ctx.mockML.setHandler(async (req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'healthy',
            model_loaded: true,
            service_auth: { required: true, configured: true }
          })
        );
      }
    });

    const healthOk = await request(ctx.app).get('/api/health');
    assert.equal(healthOk.status, 200);
    assert.equal(healthOk.body.data.status, 'healthy');
    assert.equal(ctx.mockML.getLastHeaders()['x-ml-service-token'], undefined);
    assert.equal(JSON.stringify(healthOk.body).includes('another-strong-token'), false);

    ctx.mockML.setHandler(async (req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'degraded',
            model_loaded: true,
            service_auth: { required: true, configured: false }
          })
        );
      }
    });

    const healthDegraded = await request(ctx.app).get('/api/health');
    assert.equal(healthDegraded.status, 200);
    assert.equal(healthDegraded.body.data.status, 'degraded');
  });

  it('enforces strong JWT_SECRET, ML_SERVICE_TOKEN, and CORS_ORIGIN in production validateEnv()', () => {
    const saved = {
      NODE_ENV: process.env.NODE_ENV,
      MONGODB_URI: process.env.MONGODB_URI,
      JWT_SECRET: process.env.JWT_SECRET,
      ML_SERVICE_URL: process.env.ML_SERVICE_URL,
      ML_SERVICE_TOKEN: process.env.ML_SERVICE_TOKEN,
      CORS_ORIGIN: process.env.CORS_ORIGIN
    };

    try {
      process.env.NODE_ENV = 'production';
      process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/smart_mobility_test_mlauth';
      process.env.ML_SERVICE_URL = 'https://ml.example.com';
      process.env.JWT_SECRET = 'a'.repeat(40);
      process.env.CORS_ORIGIN = 'https://app.example.com';

      delete process.env.ML_SERVICE_TOKEN;
      assert.throws(() => validateEnv(), /ML_SERVICE_TOKEN/);

      process.env.ML_SERVICE_TOKEN = 'change-me-to-a-long-random-ml-token-at-least-32-chars';
      assert.throws(() => validateEnv(), /ML_SERVICE_TOKEN/);

      process.env.ML_SERVICE_TOKEN = 'short';
      assert.throws(() => validateEnv(), /ML_SERVICE_TOKEN/);

      process.env.ML_SERVICE_TOKEN = 'b'.repeat(40);
      delete process.env.CORS_ORIGIN;
      assert.throws(() => validateEnv(), /CORS_ORIGIN/);

      process.env.CORS_ORIGIN = 'https://app.example.com';
      assert.doesNotThrow(() => validateEnv());
    } finally {
      Object.entries(saved).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  });

  it('never exposes ML_SERVICE_TOKEN or X-ML-Service-Token in client frontend assets', () => {
    const clientDir = path.resolve(__dirname, '..', '..', 'client');
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (fs.statSync(full).isDirectory()) walk(full);
        else files.push(full);
      }
    };
    walk(clientDir);

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8');
      assert.equal(content.includes('ML_SERVICE_TOKEN'), false, `${filePath} must not reference ML_SERVICE_TOKEN`);
      assert.equal(content.includes('X-ML-Service-Token'), false, `${filePath} must not reference X-ML-Service-Token`);
    }
  });

  it('supports extended cold-start ML_REQUEST_TIMEOUT_MS (85000ms) through the Node->ML request path', async () => {
    process.env.ML_REQUEST_TIMEOUT_MS = '85000';
    assert.equal(config.mlRequestTimeoutMs, 85000);

    ctx.mockML.setHandler(async (req, res, payload) => {
      if (req.url === '/predict') {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(buildMockMLResponse(payload)));
      }
    });

    const operator = await createUserInDB({ email: 'mlslow@example.com', role: ROLES.OPERATOR });
    const { agent } = await loginAs(ctx.app, operator.email);

    const res = await agent.post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(res.status, 201);
    assert.equal(res.body.data.prediction.response.prediction.predicted_hourly_bicycle_trips, 53.48);
  });
});
