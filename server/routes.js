const fs = require('fs');
const path = require('path');
const express = require('express');
const { query, getDatabaseHealth } = require('./db');
const { predictDemand, checkMLHealth } = require('./ml');
const {
  ROLES,
  HttpError,
  parseId,
  isValidDate,
  validatePredictionBody,
  validatePatchBody,
  validateUserCreate,
  validateUserUpdate
} = require('./validate');

const router = express.Router();
const HEATMAP_PATH = path.resolve(__dirname, '..', 'artifacts', 'bergen_stations.json');
let cachedHeatmap = null;

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const escapeLike = (str) => String(str).replace(/[\\%_]/g, '\\$&');
const toIso = (val) => (val ? new Date(val).toISOString() : null);
const parseJson = (val) => (typeof val === 'string' ? JSON.parse(val) : val);

function serializeUser(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    role: row.role,
    isActive: Boolean(row.is_active),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

function serializePrediction(row) {
  if (!row) return null;
  const inputJson = parseJson(row.input_json);
  const responseJson = parseJson(row.response_json);

  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    createdBy: row.creator_name
      ? {
          id: Number(row.user_id),
          name: row.creator_name,
          email: row.creator_email,
          role: row.creator_role,
          isActive: Boolean(row.creator_is_active)
        }
      : undefined,
    input: {
      ...inputJson,
      latitude: row.latitude !== null ? Number(row.latitude) : null,
      longitude: row.longitude !== null ? Number(row.longitude) : null,
      location_influences_model: false
    },
    response: responseJson,
    title: row.title || '',
    notes: row.notes || '',
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

const SELECT_PREDICTION_SQL = `
  SELECT p.*, u.name AS creator_name, u.email AS creator_email,
         u.role AS creator_role, u.is_active AS creator_is_active
  FROM predictions p
  INNER JOIN users u ON u.id = p.user_id
`;

// -----------------------------------------------------------------------------
// Health
// -----------------------------------------------------------------------------
router.get('/health', wrap(async (_req, res) => {
  const [database, ml] = await Promise.all([getDatabaseHealth(), checkMLHealth()]);
  const healthy = database.connected && ml.reachable && ml.model_loaded !== false;

  res.json({
    success: true,
    data: {
      status: healthy ? 'healthy' : 'degraded',
      service: 'smart-mobility',
      database,
      mlService: {
        reachable: Boolean(ml.reachable),
        status: ml.status || 'unknown',
        modelLoaded: Boolean(ml.model_loaded)
      }
    }
  });
}));

// -----------------------------------------------------------------------------
// Predictions & Heatmap
// -----------------------------------------------------------------------------
router.get('/predictions/heatmap', (_req, res) => {
  if (!cachedHeatmap) {
    if (!fs.existsSync(HEATMAP_PATH)) {
      throw new HttpError(404, 'Station heatmap dataset artifact is not available', 'NOT_FOUND');
    }
    cachedHeatmap = JSON.parse(fs.readFileSync(HEATMAP_PATH, 'utf8'));
  }
  res.json({ success: true, data: cachedHeatmap });
});

router.get('/predictions/dashboard-summary', wrap(async (_req, res) => {
  const [[predAgg], [userAgg], recentRows] = await Promise.all([
    query(`
      SELECT
        COUNT(*) AS totalPredictions,
        COALESCE(AVG(predicted_trips), 0) AS averagePredictedDemand,
        COALESCE(MAX(predicted_trips), 0) AS peakPredictedDemand,
        COALESCE(SUM(CASE WHEN recommendation = 'Increase bicycle availability' THEN 1 ELSE 0 END), 0) AS increaseRecommendations
      FROM predictions
    `),
    query(`
      SELECT
        COUNT(*) AS totalUsers,
        COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS activeUsers,
        COALESCE(SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END), 0) AS inactiveUsers
      FROM users
    `),
    query(`${SELECT_PREDICTION_SQL} ORDER BY p.created_at DESC, p.id DESC LIMIT 5`)
  ]);

  res.json({
    success: true,
    data: {
      scope: 'system',
      summary: {
        totalPredictions: Number(predAgg.totalPredictions || 0),
        averagePredictedDemand: Number(Number(predAgg.averagePredictedDemand || 0).toFixed(2)),
        peakPredictedDemand: Number(Number(predAgg.peakPredictedDemand || 0).toFixed(2)),
        increaseRecommendations: Number(predAgg.increaseRecommendations || 0)
      },
      usersSummary: {
        totalUsers: Number(userAgg.totalUsers || 0),
        activeUsers: Number(userAgg.activeUsers || 0),
        inactiveUsers: Number(userAgg.inactiveUsers || 0)
      },
      recentPredictions: recentRows.map(serializePrediction)
    }
  });
}));

router.post('/predictions', wrap(async (req, res) => {
  const { payload, coords, title, notes, userId } = validatePredictionBody(req.body);

  // Resolve target active owner (or default to first active Admin)
  let owner;
  if (userId) {
    const rows = await query('SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
    owner = rows[0];
    if (!owner) throw new HttpError(404, 'Selected user account was not found', 'NOT_FOUND');
    if (!owner.is_active) throw new HttpError(400, 'Cannot assign a prediction to a deactivated user', 'BAD_REQUEST');
  } else {
    const rows = await query(
      "SELECT * FROM users WHERE role = 'Admin' AND is_active = 1 ORDER BY id ASC LIMIT 1"
    );
    owner = rows[0];
    if (!owner) throw new HttpError(400, 'No active Admin user exists in the database', 'BAD_REQUEST');
  }

  // Forward strictly the 12 ML fields to FastAPI
  const mlResponse = await predictDemand(payload);

  const insertResult = await query(
    `INSERT INTO predictions (
      user_id, title, notes, target_date, target_hour, latitude, longitude,
      predicted_trips, demand_profile, recommendation, input_json, response_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      owner.id,
      title,
      notes,
      payload.date,
      payload.hour,
      coords.latitude,
      coords.longitude,
      mlResponse.prediction.predicted_hourly_bicycle_trips,
      mlResponse.prediction.demand_profile,
      mlResponse.capacity.recommendation,
      JSON.stringify(payload),
      JSON.stringify(mlResponse)
    ]
  );

  const [savedRow] = await query(`${SELECT_PREDICTION_SQL} WHERE p.id = ? LIMIT 1`, [insertResult.insertId]);
  res.status(201).json({ success: true, data: { prediction: serializePrediction(savedRow) } });
}));

router.get('/predictions', wrap(async (req, res) => {
  const q = req.query || {};
  const page = q.page !== undefined ? Number.parseInt(q.page, 10) : 1;
  const limit = q.limit !== undefined ? Number.parseInt(q.limit, 10) : 10;
  if (!Number.isInteger(page) || page < 1) throw new HttpError(400, 'page must be >= 1', 'BAD_REQUEST');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new HttpError(400, 'limit must be 1-100', 'BAD_REQUEST');

  const where = [];
  const params = [];

  if (q.date) {
    if (!isValidDate(q.date)) throw new HttpError(400, 'Invalid date filter', 'BAD_REQUEST');
    where.push('p.target_date = ?');
    params.push(q.date);
  } else {
    if (q.startDate) {
      if (!isValidDate(q.startDate)) throw new HttpError(400, 'Invalid startDate filter', 'BAD_REQUEST');
      where.push('p.target_date >= ?');
      params.push(q.startDate);
    }
    if (q.endDate) {
      if (!isValidDate(q.endDate)) throw new HttpError(400, 'Invalid endDate filter', 'BAD_REQUEST');
      where.push('p.target_date <= ?');
      params.push(q.endDate);
    }
  }

  if (q.demandProfile) {
    where.push('p.demand_profile = ?');
    params.push(String(q.demandProfile).trim());
  }
  if (q.recommendation) {
    where.push('p.recommendation = ?');
    params.push(String(q.recommendation).trim());
  }
  if (q.search && String(q.search).trim()) {
    where.push("p.title LIKE ? ESCAPE '\\\\'");
    params.push(`%${escapeLike(String(q.search).trim().slice(0, 150))}%`);
  }
  if (q.userId) {
    where.push('p.user_id = ?');
    params.push(parseId(q.userId));
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const [[{ total }], rows] = await Promise.all([
    query(`SELECT COUNT(*) AS total FROM predictions p ${whereSql}`, params),
    query(
      `${SELECT_PREDICTION_SQL} ${whereSql} ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    )
  ]);

  const totalPages = Math.max(1, Math.ceil(Number(total) / limit));
  res.json({
    success: true,
    data: rows.map(serializePrediction),
    pagination: {
      page,
      limit,
      total: Number(total),
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1
    }
  });
}));

router.get('/predictions/:id', wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const [row] = await query(`${SELECT_PREDICTION_SQL} WHERE p.id = ? LIMIT 1`, [id]);
  if (!row) throw new HttpError(404, 'Prediction record not found', 'NOT_FOUND');
  res.json({ success: true, data: { prediction: serializePrediction(row) } });
}));

router.patch('/predictions/:id', wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const updates = validatePatchBody(req.body);

  const [existing] = await query('SELECT id FROM predictions WHERE id = ? LIMIT 1', [id]);
  if (!existing) throw new HttpError(404, 'Prediction record not found', 'NOT_FOUND');

  const fields = [];
  const params = [];
  if (updates.title !== undefined) {
    fields.push('title = ?');
    params.push(updates.title);
  }
  if (updates.notes !== undefined) {
    fields.push('notes = ?');
    params.push(updates.notes);
  }
  if (fields.length > 0) {
    await query(`UPDATE predictions SET ${fields.join(', ')} WHERE id = ?`, [...params, id]);
  }

  const [updated] = await query(`${SELECT_PREDICTION_SQL} WHERE p.id = ? LIMIT 1`, [id]);
  res.json({ success: true, data: { prediction: serializePrediction(updated) } });
}));

router.delete('/predictions/:id', wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const result = await query('DELETE FROM predictions WHERE id = ?', [id]);
  if (!result.affectedRows) throw new HttpError(404, 'Prediction record not found', 'NOT_FOUND');
  res.json({ success: true, data: { deletedId: id } });
}));

// -----------------------------------------------------------------------------
// Admin Users
// -----------------------------------------------------------------------------
router.get('/admin/users', wrap(async (req, res) => {
  const q = req.query || {};
  const page = Math.max(1, Number.parseInt(q.page || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(q.limit || '20', 10) || 20));
  const offset = (page - 1) * limit;

  const where = [];
  const params = [];

  if (q.role && ROLES.includes(q.role)) {
    where.push('role = ?');
    params.push(q.role);
  }
  if (q.isActive === 'true' || q.isActive === '1') {
    where.push('is_active = 1');
  } else if (q.isActive === 'false' || q.isActive === '0') {
    where.push('is_active = 0');
  }
  if (q.search && String(q.search).trim()) {
    const pattern = `%${escapeLike(String(q.search).trim().slice(0, 100))}%`;
    where.push("(name LIKE ? ESCAPE '\\\\' OR email LIKE ? ESCAPE '\\\\')");
    params.push(pattern, pattern);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }], rows] = await Promise.all([
    query(`SELECT COUNT(*) AS total FROM users ${whereSql}`, params),
    query(`SELECT * FROM users ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, [...params, limit, offset])
  ]);

  const totalPages = Math.max(1, Math.ceil(Number(total) / limit));
  res.json({
    success: true,
    data: rows.map(serializeUser),
    pagination: {
      page,
      limit,
      total: Number(total),
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1
    }
  });
}));

router.post('/admin/users', wrap(async (req, res) => {
  const { name, email, role, isActive } = validateUserCreate(req.body);
  const result = await query(
    'INSERT INTO users (name, email, role, is_active) VALUES (?, ?, ?, ?)',
    [name, email, role, isActive ? 1 : 0]
  );
  const [user] = await query('SELECT * FROM users WHERE id = ? LIMIT 1', [result.insertId]);
  res.status(201).json({ success: true, data: { user: serializeUser(user) } });
}));

async function applyUserUpdate(id, updates) {
  const [user] = await query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');

  const losingAdmin =
    user.role === 'Admin' &&
    Boolean(user.is_active) &&
    ((updates.role !== undefined && updates.role !== 'Admin') || updates.isActive === false);

  if (losingAdmin) {
    const [{ cnt }] = await query("SELECT COUNT(*) AS cnt FROM users WHERE role = 'Admin' AND is_active = 1");
    if (Number(cnt) <= 1) {
      throw new HttpError(400, 'Cannot demote or deactivate the last active Administrator', 'BAD_REQUEST');
    }
  }

  const fields = [];
  const params = [];
  if (updates.name !== undefined) { fields.push('name = ?'); params.push(updates.name); }
  if (updates.email !== undefined) { fields.push('email = ?'); params.push(updates.email); }
  if (updates.role !== undefined) { fields.push('role = ?'); params.push(updates.role); }
  if (updates.isActive !== undefined) { fields.push('is_active = ?'); params.push(updates.isActive ? 1 : 0); }

  if (fields.length > 0) {
    await query(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, [...params, id]);
  }
  const [updated] = await query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  return serializeUser(updated);
}

router.patch('/admin/users/:id', wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const updates = validateUserUpdate(req.body);
  res.json({ success: true, data: { user: await applyUserUpdate(id, updates) } });
}));

router.patch('/admin/users/:id/role', wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const role = req.body?.role;
  if (!ROLES.includes(role)) throw new HttpError(400, `role must be one of: ${ROLES.join(', ')}`, 'BAD_REQUEST');
  res.json({ success: true, data: { user: await applyUserUpdate(id, { role }) } });
}));

router.patch('/admin/users/:id/status', wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const isActive = req.body?.isActive;
  if (typeof isActive !== 'boolean') throw new HttpError(400, 'isActive must be a boolean', 'BAD_REQUEST');
  res.json({ success: true, data: { user: await applyUserUpdate(id, { isActive }) } });
}));

module.exports = router;
