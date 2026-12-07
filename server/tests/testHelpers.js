const http = require('http');
const mysql = require('mysql2/promise');
const request = require('supertest');
const { connectDB, disconnectDB, getPool } = require('../config/db');
const { runMigrations } = require('../db/migrator');
const { createApp } = require('../app');
const { User, ROLES } = require('../models/User');

function configureTestEnv(dbSuffix = 'default', mlPort = 18000) {
  process.env.NODE_ENV = 'test';
  process.env.CORS_ORIGIN = 'http://127.0.0.1:3000,http://localhost:3000';
  process.env.ML_SERVICE_URL = `http://127.0.0.1:${mlPort}`;
  process.env.ML_REQUEST_TIMEOUT_MS = '1000';
  process.env.DB_HOST = process.env.MYSQL_TEST_HOST || process.env.DB_HOST || '127.0.0.1';
  process.env.DB_PORT = process.env.MYSQL_TEST_PORT || process.env.DB_PORT || '3306';
  process.env.DB_USER = process.env.MYSQL_TEST_USER || process.env.DB_USER || 'root';
  process.env.DB_PASSWORD =
    process.env.MYSQL_TEST_PASSWORD !== undefined
      ? process.env.MYSQL_TEST_PASSWORD
      : process.env.DB_PASSWORD !== undefined
        ? process.env.DB_PASSWORD
        : '';
  process.env.DB_NAME = `smart_mobility_test_${dbSuffix}`;
  delete process.env.DATABASE_URL;
  delete process.env.MYSQL_URL;
  delete process.env.DB_SSL;
}

function buildValidPredictionInput(overrides = {}) {
  return {
    date: '2023-05-15',
    hour: 8,
    temperature: 14.2,
    max_temperature: 17.0,
    min_temperature: 10.5,
    wind_speed: 2.8,
    precipitation: 0.0,
    humidity: 68.0,
    weather: 3,
    sunshine: 55.0,
    season: 1,
    is_holiday: false,
    ...overrides
  };
}

function buildMockMLResponse(payload = {}, overrides = {}) {
  const trips = overrides.predictedTrips ?? 53.48;
  const profile = overrides.demandProfile ?? 'Contextual demand profile 4';
  const recommendation = overrides.recommendation ?? 'Increase bicycle availability';
  const baseline = overrides.baseline ?? 34.43;
  const pctDiff = Number((((trips - baseline) / baseline) * 100).toFixed(2));
  const concurrent = Number(((trips * 14.68) / 60).toFixed(2));
  const recommendedCapacity = Number((concurrent * 1.2).toFixed(2));

  return {
    input: {
      date: payload.date || '2023-05-15',
      hour: payload.hour ?? 8,
      day_of_week: 0,
      day_name: 'Monday',
      is_weekend: false
    },
    prediction: {
      predicted_hourly_bicycle_trips: trips,
      demand_profile: profile,
      profile_average_demand: 52.8,
      profile_description: 'Contextual profile description',
      profile_statistics: {
        cluster_id: 1,
        count: 1424,
        pct_of_training: 20.3,
        mean: 52.8,
        median: 50.0,
        std: 43.85,
        min: 0,
        max: 206,
        p10: 0,
        p25: 10.8,
        p75: 79.0,
        p90: 108.0
      }
    },
    baseline: {
      weekday_hour_baseline_demand: baseline,
      difference_from_baseline_pct: overrides.diffPct ?? pctDiff
    },
    capacity: {
      recommendation,
      estimated_concurrent_bicycles: concurrent,
      recommended_concurrent_capacity: recommendedCapacity,
      mean_trip_duration_minutes: 14.68,
      safety_buffer_pct: 20
    },
    station_allocation: {
      method: 'Historical share-based allocation.',
      top_stations: [
        {
          station_id: 220,
          station_name: 'Møllendalsplass',
          historical_share_pct: 3.53,
          expected_pickups: Number((trips * 0.0353).toFixed(2))
        },
        {
          station_id: 138,
          station_name: 'C. Sundts gate',
          historical_share_pct: 2.97,
          expected_pickups: Number((trips * 0.0297).toFixed(2))
        }
      ],
      remaining_stations: {
        share_pct: 93.5,
        expected_pickups: Number((trips * 0.935).toFixed(2))
      }
    },
    training_period: {
      start: '2023-01-01 04:00:00',
      end: '2023-10-19 23:00:00'
    },
    warnings: overrides.warnings || [],
    created_at: '2026-12-07T06:00:00.000Z',
    prediction_record_id: null
  };
}

function createMockMLServer() {
  let lastRequestBody = null;
  let lastRequestHeaders = null;
  let customHandler = null;

  const server = http.createServer((req, res) => {
    let rawBody = '';
    req.on('data', (chunk) => {
      rawBody += chunk;
    });
    req.on('end', async () => {
      let parsedBody = null;
      if (rawBody) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          parsedBody = rawBody;
        }
      }

      if (req.url === '/predict' && req.method === 'POST') {
        lastRequestBody = parsedBody;
        lastRequestHeaders = { ...req.headers };
        if (customHandler) {
          await customHandler(req, res, parsedBody);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(buildMockMLResponse(parsedBody)));
        return;
      }

      if (req.url === '/health' && req.method === 'GET') {
        lastRequestHeaders = { ...req.headers };
        if (customHandler) {
          await customHandler(req, res, null);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'healthy', model_loaded: true }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Not found' }));
    });
  });

  return {
    start: () =>
      new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const { port } = server.address();
          resolve(port);
        });
      }),
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
    getLastPayload: () => lastRequestBody,
    getLastHeaders: () => lastRequestHeaders,
    setHandler: (fn) => {
      customHandler = fn;
    },
    resetHandler: () => {
      customHandler = null;
      lastRequestBody = null;
      lastRequestHeaders = null;
    }
  };
}

async function setupSuite(dbSuffix) {
  const mockML = createMockMLServer();
  const port = await mockML.start();
  configureTestEnv(dbSuffix, port);

  try {
    await runMigrations({ silent: true });
    await connectDB();

    const pool = getPool();
    await pool.query('DELETE FROM prediction_station_allocations');
    await pool.query('DELETE FROM prediction_history');
    await pool.query('DELETE FROM users');
  } catch (err) {
    await disconnectDB().catch(() => {});
    await mockML.stop().catch(() => {});
    throw err;
  }

  const app = createApp();
  return {
    app,
    mockML,
    mlPort: port,
    async teardown() {
      const dbName = process.env.DB_NAME;
      await disconnectDB().catch(() => {});
      try {
        const conn = await mysql.createConnection({
          host: process.env.DB_HOST,
          port: Number.parseInt(process.env.DB_PORT || '3306', 10),
          user: process.env.DB_USER,
          password: process.env.DB_PASSWORD ?? '',
          allowPublicKeyRetrieval: true
        });
        try {
          await conn.query(`DROP DATABASE IF EXISTS \`${dbName.replace(/`/g, '``')}\``);
        } finally {
          await conn.end();
        }
      } finally {
        await mockML.stop();
      }
    },
    async clearData() {
      const p = getPool();
      await p.query('DELETE FROM prediction_station_allocations');
      await p.query('DELETE FROM prediction_history');
      await p.query('DELETE FROM users');
      mockML.resetHandler();
      process.env.ML_SERVICE_URL = `http://127.0.0.1:${port}`;
      delete process.env.ML_SERVICE_TOKEN;
      process.env.ML_REQUEST_TIMEOUT_MS = '1000';
    }
  };
}

async function createUserInDB({
  name = 'Test User',
  email,
  role = ROLES.OPERATOR,
  isActive = true
}) {
  return User.create({
    name,
    email: String(email).toLowerCase(),
    role,
    isActive
  });
}

module.exports = {
  ROLES,
  request,
  setupSuite,
  createMockMLServer,
  buildValidPredictionInput,
  buildMockMLResponse,
  createUserInDB
};
