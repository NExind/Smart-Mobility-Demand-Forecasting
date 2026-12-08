const http = require('http');
const path = require('path');
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');
const request = require('supertest');

dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env') });
process.env.NODE_ENV = 'test';

const { getDbConfig, initDB, closeDB, query, seedDefaultUsers } = require('../db');
const { createApp } = require('../server');
const { parseCoordinatePair, isWithinTrainedArea } = require('../../client/js/common');

const TEST_DB = 'smart_mobility_test';

function validInput(overrides = {}) {
  return {
    date: '2023-05-15',
    hour: 8,
    temperature: 14.2,
    max_temperature: 17.0,
    min_temperature: 10.5,
    wind_speed: 2.8,
    precipitation: 0.0,
    humidity: 68,
    weather: 3,
    sunshine: 55,
    season: 1,
    is_holiday: false,
    ...overrides
  };
}

function mockMLPayload(input = {}, trips = 53.48, profile = 'Contextual demand profile 4', rec = 'Increase bicycle availability') {
  return {
    input: { date: input.date || '2023-05-15', hour: input.hour ?? 8, day_of_week: 0, day_name: 'Monday', is_weekend: false },
    prediction: {
      predicted_hourly_bicycle_trips: trips,
      demand_profile: profile,
      profile_average_demand: 52.8,
      profile_description: 'Contextual profile'
    },
    baseline: { weekday_hour_baseline_demand: 34.43, difference_from_baseline_pct: 55.33 },
    capacity: {
      recommendation: rec,
      estimated_concurrent_bicycles: 13.08,
      recommended_concurrent_capacity: 15.7,
      mean_trip_duration_minutes: 14.68,
      safety_buffer_pct: 20
    },
    station_allocation: {
      method: 'Historical share-based allocation.',
      top_stations: [
        { station_id: 220, station_name: 'Møllendalsplass', historical_share_pct: 3.53, expected_pickups: 1.89 }
      ],
      remaining_stations: { share_pct: 96.47, expected_pickups: 51.59 }
    },
    training_period: { start: '2023-01-01 04:00:00', end: '2023-10-19 23:00:00' },
    warnings: [],
    created_at: '2026-12-07T06:00:00.000Z',
    prediction_record_id: null
  };
}

describe('Smart Mobility Demand Forecasting Application Suite', () => {
  let app;
  let mlServer;
  let mlPort;
  let lastMlBody = null;
  let mlOverride = null;

  before(async () => {
    mlServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', async () => {
        const parsed = raw ? JSON.parse(raw) : null;
        if (req.url === '/predict' && req.method === 'POST') {
          lastMlBody = parsed;
          if (mlOverride) return mlOverride(req, res, parsed);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(mockMLPayload(parsed)));
          return;
        }
        if (req.url === '/health' && req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'healthy', model_loaded: true }));
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });

    await new Promise((resolve) => mlServer.listen(0, '127.0.0.1', resolve));
    mlPort = mlServer.address().port;
    process.env.ML_SERVICE_URL = `http://127.0.0.1:${mlPort}`;
    process.env.ML_REQUEST_TIMEOUT_MS = '1000';

    await initDB(TEST_DB);
    app = createApp();
  });

  after(async () => {
    await closeDB().catch(() => {});
    if (mlServer) await new Promise((resolve) => mlServer.close(resolve));
    const conn = await mysql.createConnection({
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number.parseInt(process.env.DB_PORT || '3306', 10),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD ?? '',
      allowPublicKeyRetrieval: true
    });
    try {
      await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    } finally {
      await conn.end();
    }
  });

  beforeEach(async () => {
    await query('DELETE FROM predictions');
    await query('DELETE FROM users');
    await seedDefaultUsers();
    lastMlBody = null;
    mlOverride = null;
    process.env.ML_SERVICE_URL = `http://127.0.0.1:${mlPort}`;
    process.env.ML_REQUEST_TIMEOUT_MS = '1000';
    delete process.env.ML_SERVICE_TOKEN;
  });

  it('serves all UI pages, Leaflet assets, and health endpoint', async () => {
    for (const p of ['/', '/dashboard', '/predict', '/results', '/history', '/prediction-details', '/predictions/1', '/admin/users']) {
      const res = await request(app).get(p);
      assert.equal(res.status, 200, `Expected 200 for ${p}`);
      assert.match(res.headers['content-type'], /text\/html/);
    }
    assert.equal((await request(app).get('/vendor/leaflet/leaflet.js')).status, 200);
    assert.equal((await request(app).get('/js/common.js')).status, 200);
    assert.equal((await request(app).get('/js/map.js')).status, 200);

    const health = await request(app).get('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.data.status, 'healthy');
    assert.equal(health.body.data.service, 'smart-mobility');
    assert.equal(health.body.data.database.connected, true);
    assert.equal(health.body.data.mlService.modelLoaded, true);
  });

  it('parses DATABASE_URL and DB_SSL settings cleanly for cloud MySQL', () => {
    const prevUrl = process.env.DATABASE_URL;
    const prevSsl = process.env.DB_SSL;
    try {
      process.env.DATABASE_URL = 'mysql://cloud_user:p%40ss@db.example.com:25060/smart_mobility?ssl-mode=REQUIRED';
      delete process.env.DB_SSL;
      const cfg = getDbConfig();
      assert.equal(cfg.usingUrl, true);
      assert.equal(cfg.host, 'db.example.com');
      assert.equal(cfg.port, 25060);
      assert.equal(cfg.user, 'cloud_user');
      assert.equal(cfg.password, 'p@ss');
      assert.equal(cfg.database, 'smart_mobility');
      assert.deepEqual(cfg.ssl, { rejectUnauthorized: true });
    } finally {
      if (prevUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevUrl;
      if (prevSsl === undefined) delete process.env.DB_SSL;
      else process.env.DB_SSL = prevSsl;
    }
  });

  it('validates client coordinate helper accurately', () => {
    assert.deepEqual(parseCoordinatePair('', ''), { valid: true, empty: true, latitude: null, longitude: null });
    assert.equal(parseCoordinatePair('60.3913', '').valid, false);
    assert.equal(parseCoordinatePair('95', '5.3').valid, false);
    assert.equal(isWithinTrainedArea(60.3913, 5.3221), true);
    assert.equal(isWithinTrainedArea(17.385, 78.4867), false);
  });

  it('creates prediction forwarding only 12 ML fields, persists coords/notes, and handles ML errors', async () => {
    const input = validInput();
    const res = await request(app).post('/api/predictions').send({
      ...input,
      latitude: 60.3913,
      longitude: 5.3221,
      title: 'Bergen Morning Peak',
      notes: 'Dispatch extra bikes'
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.prediction.input.latitude, 60.3913);
    assert.equal(res.body.data.prediction.input.location_influences_model, false);
    assert.deepEqual(lastMlBody, input);
    assert.equal(Object.keys(lastMlBody).length, 12);

    // Invalid inputs rejected before ML call
    lastMlBody = null;
    assert.equal((await request(app).post('/api/predictions').send(validInput({ hour: 25 }))).status, 400);
    assert.equal((await request(app).post('/api/predictions').send(validInput({ latitude: 60.39 }))).status, 400);
    assert.equal(lastMlBody, null);

    // ML 422 holiday mismatch mapped without persisting
    mlOverride = (_req, r) => {
      r.writeHead(422, { 'Content-Type': 'application/json' });
      r.end(JSON.stringify({ detail: 'Holiday mismatch' }));
    };
    const mismatch = await request(app).post('/api/predictions').send(validInput());
    assert.equal(mismatch.status, 422);

    // ML unreachable mapped to 503
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:59998';
    const down = await request(app).post('/api/predictions').send(validInput());
    assert.equal(down.status, 503);
  });

  it('supports prediction history filtering, pagination, PATCH metadata only, DELETE, summary, and heatmap', async () => {
    await request(app).post('/api/predictions').send({ ...validInput({ date: '2023-01-10' }), title: 'Winter Run' });
    await request(app).post('/api/predictions').send({ ...validInput({ date: '2023-05-15' }), title: 'Spring (Peak)' });

    const listRes = await request(app).get('/api/predictions?search=' + encodeURIComponent('(Peak)'));
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.length, 1);
    const id = listRes.body.data[0].id;

    // Block immutable field mutation
    assert.equal((await request(app).patch(`/api/predictions/${id}`).send({ title: 'X', input: {} })).status, 400);

    // Allow title + notes update
    const patched = await request(app).patch(`/api/predictions/${id}`).send({ title: 'Updated Title', notes: 'Updated Notes' });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.data.prediction.title, 'Updated Title');

    // Dashboard summary & heatmap
    const sum = await request(app).get('/api/predictions/dashboard-summary');
    assert.equal(sum.status, 200);
    assert.equal(sum.body.data.summary.totalPredictions, 2);

    const hm = await request(app).get('/api/predictions/heatmap');
    assert.equal(hm.status, 200);
    assert.equal(hm.body.data.stationCount, 122);

    // Delete single record
    assert.equal((await request(app).delete(`/api/predictions/${id}`)).status, 200);
    assert.equal((await request(app).get(`/api/predictions/${id}`)).status, 404);
  });

  it('manages admin users, enforces last active Admin guard, and retains deactivated user history', async () => {
    const usersRes = await request(app).get('/api/admin/users');
    const admin = usersRes.body.data.find((u) => u.role === 'Admin');

    // Create user & duplicate rejection
    const created = await request(app).post('/api/admin/users').send({
      name: 'Alex Planner',
      email: 'alex@example.com',
      role: 'Operator',
      isActive: true
    });
    assert.equal(created.status, 201);
    const userId = created.body.data.user.id;
    assert.equal((await request(app).post('/api/admin/users').send({ name: 'Dup', email: 'ALEX@example.com', role: 'Rider' })).status, 409);

    // Create prediction owned by Alex, then deactivate Alex
    const pred = await request(app).post('/api/predictions').send({ ...validInput(), userId, title: 'Op Forecast' });
    assert.equal(pred.status, 201);
    assert.equal((await request(app).patch(`/api/admin/users/${userId}/status`).send({ isActive: false })).status, 200);

    // History retained; new predictions blocked for deactivated user
    const fetched = await request(app).get(`/api/predictions/${pred.body.data.prediction.id}`);
    assert.equal(fetched.status, 200);
    assert.equal(fetched.body.data.prediction.createdBy.isActive, false);
    assert.equal((await request(app).post('/api/predictions').send({ ...validInput(), userId })).status, 400);

    // Last active Admin cannot be demoted or deactivated
    assert.equal((await request(app).patch(`/api/admin/users/${admin.id}/role`).send({ role: 'Operator' })).status, 400);
    assert.equal((await request(app).patch(`/api/admin/users/${admin.id}/status`).send({ isActive: false })).status, 400);
  });
});
