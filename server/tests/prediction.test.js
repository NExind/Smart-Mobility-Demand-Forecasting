const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { PredictionHistory } = require('../models/PredictionHistory');
const {
  setupSuite,
  buildValidPredictionInput,
  buildMockMLResponse,
  createUserInDB,
  ROLES
} = require('./testHelpers');

describe('ML Integration, Coordinates & Prediction Creation API', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('prediction');
  });

  after(async () => {
    if (ctx) await ctx.teardown();
  });

  beforeEach(async () => {
    await ctx.clearData();
  });

  it('forwards exact 12-field ML payload without coordinates/metadata while persisting coordinates and prediction in MySQL', async () => {
    const admin = await createUserInDB({
      name: 'System Administrator',
      email: 'admin@example.com',
      role: ROLES.ADMIN
    });

    const mlInput = buildValidPredictionInput();
    const res = await request(ctx.app).post('/api/predictions').send({
      ...mlInput,
      latitude: 17.385,
      longitude: 78.4867,
      title: 'Hyderabad Test Location',
      notes: 'Monitor Møllendalsplass station'
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);

    const saved = res.body.data.prediction;
    assert.equal(saved.userId, admin.id);
    assert.equal(saved.title, 'Hyderabad Test Location');
    assert.equal(saved.notes, 'Monitor Møllendalsplass station');
    assert.equal(saved.input.latitude, 17.385);
    assert.equal(saved.input.longitude, 78.4867);
    assert.equal(saved.input.location_influences_model, false);
    assert.equal(saved.response.prediction.predicted_hourly_bicycle_trips, 53.48);

    // Ensure coordinates, title, notes, userId were NOT sent to Python ML endpoint
    const sentToML = ctx.mockML.getLastPayload();
    assert.deepEqual(sentToML, mlInput);
    assert.equal(Object.keys(sentToML).length, 12);

    const dbRecord = await PredictionHistory.findById(saved.id);
    assert.ok(dbRecord);
    assert.equal(dbRecord.userId, admin.id);
    assert.equal(dbRecord.input.latitude, 17.385);
    assert.equal(dbRecord.input.longitude, 78.4867);
    assert.equal(dbRecord.response.station_allocation.top_stations.length, 2);
  });

  it('returns 503 when ML service is unavailable and does not persist failed prediction', async () => {
    await createUserInDB({ email: 'admin2@example.com', role: ROLES.ADMIN });
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:59999';

    const res = await request(ctx.app).post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(res.status, 503);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, 'ML_SERVICE_UNAVAILABLE');
    assert.equal(await PredictionHistory.countAll(), 0);
  });

  it('maps ML service timeout to 504 without creating a record', async () => {
    await createUserInDB({ email: 'admin3@example.com', role: ROLES.ADMIN });

    process.env.ML_REQUEST_TIMEOUT_MS = '80';
    ctx.mockML.setHandler(async (_req, res) => {
      await new Promise((r) => setTimeout(r, 250));
      if (!res.writableEnded) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(buildMockMLResponse()));
      }
    });

    const res = await request(ctx.app).post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(res.status, 504);
    assert.equal(res.body.error.code, 'ML_SERVICE_TIMEOUT');
  });

  it('maps delayed response-body timeout (after headers arrive promptly) to 504 without persisting', async () => {
    await createUserInDB({ email: 'admin3b@example.com', role: ROLES.ADMIN });

    process.env.ML_REQUEST_TIMEOUT_MS = '80';
    ctx.mockML.setHandler(async (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"input":');
      await new Promise((r) => setTimeout(r, 250));
      if (!res.writableEnded && !res.destroyed) {
        res.end('{"incomplete":true}');
      }
    });

    const res = await request(ctx.app).post('/api/predictions').send(buildValidPredictionInput());
    assert.equal(res.status, 504);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, 'ML_SERVICE_TIMEOUT');
    assert.equal(await PredictionHistory.countAll(), 0);
  });

  it('maps Python ML 422 holiday mismatch and 502 invalid response gracefully', async () => {
    await createUserInDB({ email: 'admin4@example.com', role: ROLES.ADMIN });

    ctx.mockML.setHandler(async (_req, res) => {
      res.writeHead(422, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Holiday mismatch for 2023-05-01' }));
    });

    const mismatchRes = await request(ctx.app)
      .post('/api/predictions')
      .send(buildValidPredictionInput({ date: '2023-05-01' }));
    assert.equal(mismatchRes.status, 422);
    assert.match(mismatchRes.body.error.message, /Holiday mismatch/);

    ctx.mockML.setHandler(async (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ unexpected: true }));
    });

    const badPayloadRes = await request(ctx.app)
      .post('/api/predictions')
      .send(buildValidPredictionInput());
    assert.equal(badPayloadRes.status, 502);
    assert.equal(badPayloadRes.body.error.code, 'ML_INVALID_RESPONSE');
  });

  it('rejects invalid ML inputs and invalid or unpaired coordinates before calling ML service', async () => {
    await createUserInDB({ email: 'admin5@example.com', role: ROLES.ADMIN });

    const invalidCases = [
      buildValidPredictionInput({ date: '2023-02-30' }),
      buildValidPredictionInput({ hour: 24 }),
      buildValidPredictionInput({ temperature: 25, max_temperature: 17, min_temperature: 10 }),
      buildValidPredictionInput({ min_temperature: 20, temperature: 14, max_temperature: 17 }),
      buildValidPredictionInput({ humidity: 120 }),
      buildValidPredictionInput({ wind_speed: -1 }),
      buildValidPredictionInput({ is_holiday: 'yes' }),
      buildValidPredictionInput({ latitude: 17.385 }),
      buildValidPredictionInput({ longitude: 78.4867 }),
      buildValidPredictionInput({ latitude: 95, longitude: 78.4867 }),
      buildValidPredictionInput({ latitude: 17.385, longitude: -185 }),
      buildValidPredictionInput({ latitude: 'invalid', longitude: 78.4867 })
    ];

    for (const badInput of invalidCases) {
      const res = await request(ctx.app).post('/api/predictions').send(badInput);
      assert.equal(res.status, 400);
      assert.equal(res.body.success, false);
    }

    assert.equal(ctx.mockML.getLastPayload(), null);
  });
});
