const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { getPool } = require('../config/db');
const { runMigrations } = require('../db/migrator');
const { seedUsers } = require('../scripts/seed');
const { PredictionHistory } = require('../models/PredictionHistory');
const { User, ROLES } = require('../models/User');
const {
  setupSuite,
  buildValidPredictionInput,
  buildMockMLResponse,
  createUserInDB
} = require('./testHelpers');

describe('MySQL Schema, Migrations, Seed Idempotency & FK Integrity', () => {
  let ctx;

  before(async () => {
    ctx = await setupSuite('mysql_schema');
  });

  after(async () => {
    if (ctx) await ctx.teardown();
  });

  beforeEach(async () => {
    await ctx.clearData();
  });

  it('connects MySQL pool and reports healthy MySQL status in GET /api/health', async () => {
    const res = await request(ctx.app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.status, 'healthy');
    assert.equal(res.body.data.database.engine, 'mysql');
    assert.equal(res.body.data.database.connected, true);
    assert.equal(res.body.data.database.state, 'connected');
  });

  it('tracks applied migrations in schema_migrations and runs migrations idempotently', async () => {
    const pool = getPool();
    const [rows] = await pool.query('SELECT version, name FROM schema_migrations');
    assert.ok(rows.length >= 1);
    assert.equal(rows[0].version, '001');

    const secondRun = await runMigrations({ silent: true });
    assert.equal(secondRun.applied.length, 0);
  });

  it('seeds initial default users idempotently without overwriting admin updates', async () => {
    const first = await seedUsers({ silent: true, manageConnection: false });
    assert.equal(first.created.length, 3);
    assert.equal(first.skipped.length, 0);

    const admin = await User.findOne({ email: 'admin@local.test' });
    const operator = await User.findOne({ email: 'operator@local.test' });
    const rider = await User.findOne({ email: 'rider@local.test' });
    assert.equal(admin.role, ROLES.ADMIN);
    assert.equal(operator.role, ROLES.OPERATOR);
    assert.equal(rider.role, ROLES.RIDER);

    // Modify operator name and status, then run seed again
    await User.updateById(operator.id, { name: 'Edited Operator', isActive: false });
    const second = await seedUsers({ silent: true, manageConnection: false });
    assert.equal(second.created.length, 0);
    assert.equal(second.skipped.length, 3);

    const refreshed = await User.findById(operator.id);
    assert.equal(refreshed.name, 'Edited Operator');
    assert.equal(refreshed.isActive, false);
  });

  it('enforces foreign-key integrity between users, prediction_history, and station allocations', async () => {
    const user = await createUserInDB({ email: 'fkuser@example.com', role: ROLES.OPERATOR });
    const saved = await PredictionHistory.create({
      userId: user.id,
      input: buildValidPredictionInput(),
      coordinates: { latitude: 17.385, longitude: 78.4867 },
      response: buildMockMLResponse(),
      title: 'FK Test Record'
    });

    const pool = getPool();
    const [allocRows] = await pool.query(
      'SELECT * FROM prediction_station_allocations WHERE prediction_id = ?',
      [saved.id]
    );
    assert.equal(allocRows.length, 2);

    // ON DELETE RESTRICT protects prediction history from accidental user deletion
    await assert.rejects(
      () => pool.query('DELETE FROM users WHERE id = ?', [user.id]),
      (err) => err && err.code === 'ER_ROW_IS_REFERENCED_2'
    );

    // ON DELETE CASCADE cleans child station allocations when a prediction is deleted
    await PredictionHistory.deleteById(saved.id);
    const [afterDel] = await pool.query(
      'SELECT * FROM prediction_station_allocations WHERE prediction_id = ?',
      [saved.id]
    );
    assert.equal(afterDel.length, 0);
  });
});
