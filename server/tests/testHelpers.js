const http = require('http');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const request = require('supertest');
const { connectDB, disconnectDB } = require('../config/db');
const { createApp } = require('../app');
const { User, ROLES } = require('../models/User');
const { PredictionHistory } = require('../models/PredictionHistory');

function configureTestEnv(dbSuffix = 'default', mlPort = 18000) {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.COOKIE_NAME = 'sm_auth_token';
  process.env.COOKIE_SECURE = 'false';
  process.env.BCRYPT_SALT_ROUNDS = '4';
  process.env.CORS_ORIGIN = 'http://127.0.0.1:3000,http://localhost:3000';
  process.env.LOGIN_RATE_LIMIT_WINDOW_MS = '60000';
  process.env.LOGIN_RATE_LIMIT_MAX = '100';
  process.env.ML_SERVICE_URL = `http://127.0.0.1:${mlPort}`;
  process.env.ML_REQUEST_TIMEOUT_MS = '1000';

  const baseUri = process.env.MONGODB_TEST_URI_BASE || 'mongodb://127.0.0.1:27017';
  process.env.MONGODB_URI = `${baseUri}/smart_mobility_test_${dbSuffix}`;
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
    created_at: '2026-11-27T04:56:05.563Z',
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

  await connectDB(process.env.MONGODB_URI);
  await User.deleteMany({});
  await PredictionHistory.deleteMany({});

  const app = createApp();
  return {
    app,
    mockML,
    mlPort: port,
    async teardown() {
      const mongoose = require('mongoose');
      if (mongoose.connection.readyState === 1) {
        await mongoose.connection.dropDatabase();
      }
      await disconnectDB();
      await mockML.stop();
    },
    async clearData() {
      await User.deleteMany({});
      await PredictionHistory.deleteMany({});
      mockML.resetHandler();
      process.env.ML_SERVICE_URL = `http://127.0.0.1:${port}`;
      delete process.env.ML_SERVICE_TOKEN;
      process.env.ML_REQUEST_TIMEOUT_MS = '1000';
      process.env.LOGIN_RATE_LIMIT_MAX = '100';
    }
  };
}

async function createUserInDB({
  name = 'Test User',
  email,
  password = 'Password123!',
  role = ROLES.OPERATOR,
  isActive = true
}) {
  const passwordHash = await bcrypt.hash(password, 4);
  return User.create({
    name,
    email: email.toLowerCase(),
    passwordHash,
    role,
    isActive
  });
}

async function loginAs(app, email, password = 'Password123!') {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  return { agent, res };
}

module.exports = {
  ROLES,
  setupSuite,
  buildValidPredictionInput,
  buildMockMLResponse,
  createUserInDB,
  loginAs
};
