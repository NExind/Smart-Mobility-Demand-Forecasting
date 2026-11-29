const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { PredictionHistory } = require('../models/PredictionHistory');
const {
  setupSuite,
  buildValidPredictionInput,
  buildMockMLResponse,
  createUserInDB,
  loginAs,
  ROLES
} = require('./testHelpers');

describe('ML Integration & Prediction Creation API', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('prediction');
  });

  after(async () => {
    await ctx.teardown();
  });

  beforeEach(async () => {
    await ctx.clearData();
  });

  it('forwards exact 12-field payload to Python ML service, saves full result under userId, and strips metadata from ML payload', async () => {
    const operator = await createUserInDB({
      email: 'op1@example.com',
      role: ROLES.OPERATOR
    });
    const { agent } = await loginAs(ctx.app, operator.email);

    const mlInput = buildValidPredictionInput();
    const res = await agent.post('/api/predictions').send({
      ...mlInput,
      title: 'Monday Morning Commute Forecast',
      notes: 'Monitor Møllendalsplass station'
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);

    const saved = res.body.data.prediction;
    assert.equal(saved.userId, String(operator._id));
    assert.equal(saved.title, 'Monday Morning Commute Forecast');
    assert.equal(saved.notes, 'Monitor Møllendalsplass station');
    assert.deepEqual(saved.input, mlInput);
    assert.equal(saved.response.prediction.predicted_hourly_bicycle_trips, 53.48);

    // Ensure metadata title/notes were NOT sent to Python ML endpoint
    const sentToML = ctx.mockML.getLastPayload();
    assert.deepEqual(sentToML, mlInput);
    assert.equal(Object.keys(sentToML).length, 12);

    const dbRecord = await PredictionHistory.findById(saved.id);
    assert.ok(dbRecord);
    assert.equal(String(dbRecord.userId), String(operator._id));
  });

  it('returns 503 when ML service is unavailable and does not persist failed prediction', async () => {
    const operator = await createUserInDB({
      email: 'op2@example.com',
      role: ROLES.OPERATOR
    });
    const { agent } = await loginAs(ctx.app, operator.email);

    // Point ML_SERVICE_URL to a closed localhost port
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:59999';

    const res = await agent.post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(res.status, 503);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, 'ML_SERVICE_UNAVAILABLE');

    const count = await PredictionHistory.countDocuments({});
    assert.equal(count, 0);
  });

  it('maps ML service timeout to 504 without creating a record', async () => {
    const operator = await createUserInDB({
      email: 'op3@example.com',
      role: ROLES.OPERATOR
    });
    const { agent } = await loginAs(ctx.app, operator.email);

    process.env.ML_REQUEST_TIMEOUT_MS = '80';
    ctx.mockML.setHandler(async (_req, res) => {
      await new Promise((r) => setTimeout(r, 250));
      if (!res.writableEnded) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(buildMockMLResponse()));
      }
    });

    const res = await agent.post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(res.status, 504);
    assert.equal(res.body.error.code, 'ML_SERVICE_TIMEOUT');
  });

  it('maps delayed response-body timeout (after headers arrive promptly) to 504 without persisting', async () => {
    const operator = await createUserInDB({
      email: 'op3body@example.com',
      role: ROLES.OPERATOR
    });
    const { agent } = await loginAs(ctx.app, operator.email);

    process.env.ML_REQUEST_TIMEOUT_MS = '80';
    ctx.mockML.setHandler(async (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"input":');
      await new Promise((r) => setTimeout(r, 250));
      if (!res.writableEnded && !res.destroyed) {
        res.end('{"incomplete":true}');
      }
    });

    const res = await agent.post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(res.status, 504);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, 'ML_SERVICE_TIMEOUT');
    assert.equal(await PredictionHistory.countDocuments({}), 0);
  });

  it('maps Python ML 422 holiday mismatch and 502 invalid response gracefully', async () => {
    const operator = await createUserInDB({
      email: 'op4@example.com',
      role: ROLES.OPERATOR
    });
    const { agent } = await loginAs(ctx.app, operator.email);

    ctx.mockML.setHandler(async (_req, res) => {
      res.writeHead(422, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Holiday mismatch for 2023-05-01' }));
    });

    const mismatchRes = await agent.post('/api/predictions').send(buildValidPredictionInput({ date: '2023-05-01' }));
    assert.equal(mismatchRes.status, 422);
    assert.match(mismatchRes.body.error.message, /Holiday mismatch/);

    ctx.mockML.setHandler(async (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ unexpected: true }));
    });

    const badPayloadRes = await agent.post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(badPayloadRes.status, 502);
    assert.equal(badPayloadRes.body.error.code, 'ML_INVALID_RESPONSE');
  });

  it('rejects invalid prediction input before calling ML service', async () => {
    const operator = await createUserInDB({
      email: 'op5@example.com',
      role: ROLES.OPERATOR
    });
    const { agent } = await loginAs(ctx.app, operator.email);

    const invalidCases = [
      buildValidPredictionInput({ date: '2023-02-30' }),
      buildValidPredictionInput({ hour: 24 }),
      buildValidPredictionInput({ temperature: 25, max_temperature: 17, min_temperature: 10 }),
      buildValidPredictionInput({ min_temperature: 20, temperature: 14, max_temperature: 17 }),
      buildValidPredictionInput({ humidity: 120 }),
      buildValidPredictionInput({ wind_speed: -1 }),
      buildValidPredictionInput({ is_holiday: 'yes' })
    ];

    for (const badInput of invalidCases) {
      const res = await agent.post('/api/predictions').send(badInput);
      assert.equal(res.status, 400);
      assert.equal(res.body.success, false);
    }

    assert.equal(ctx.mockML.getLastPayload(), null);
  });
});
