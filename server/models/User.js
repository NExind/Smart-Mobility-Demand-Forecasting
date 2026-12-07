const { getPool, query } = require('../config/db');
const { ConflictError } = require('../utils/errors');

const ROLES = Object.freeze({
  ADMIN: 'Admin',
  OPERATOR: 'Operator',
  RIDER: 'Rider'
});

const ALLOWED_ROLES = Object.freeze(Object.values(ROLES));
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatTimestamp(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? String(val) : parsed.toISOString();
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function serializeUser(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    role: row.role,
    isActive: Boolean(row.is_active),
    createdAt: formatTimestamp(row.created_at),
    updatedAt: formatTimestamp(row.updated_at)
  };
}

const User = {
  async findById(id) {
    const parsedId = Number.parseInt(id, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) return null;
    const rows = await query(
      'SELECT id, name, email, role, is_active, created_at, updated_at FROM users WHERE id = ? LIMIT 1',
      [parsedId]
    );
    return serializeUser(rows[0]);
  },

  async findOne({ email } = {}) {
    if (!email) return null;
    const rows = await query(
      'SELECT id, name, email, role, is_active, created_at, updated_at FROM users WHERE email = ? LIMIT 1',
      [String(email).trim().toLowerCase()]
    );
    return serializeUser(rows[0]);
  },

  async findPrimaryActiveAdmin() {
    const rows = await query(
      "SELECT id, name, email, role, is_active, created_at, updated_at FROM users WHERE role = 'Admin' AND is_active = 1 ORDER BY id ASC LIMIT 1"
    );
    return serializeUser(rows[0]);
  },

  async countActiveAdmins() {
    const rows = await query(
      "SELECT COUNT(*) AS cnt FROM users WHERE role = 'Admin' AND is_active = 1"
    );
    return Number(rows[0]?.cnt || 0);
  },

  async create({ name, email, role = ROLES.RIDER, isActive = true }) {
    const normalizedName = String(name || '').trim();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const pool = getPool();

    try {
      const [result] = await pool.query(
        'INSERT INTO users (name, email, role, is_active) VALUES (?, ?, ?, ?)',
        [normalizedName, normalizedEmail, role, isActive ? 1 : 0]
      );
      return await this.findById(result.insertId);
    } catch (err) {
      if (err && err.code === 'ER_DUP_ENTRY') {
        throw new ConflictError('An account with this email already exists');
      }
      throw err;
    }
  },

  async updateById(id, updates = {}) {
    const parsedId = Number.parseInt(id, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) return null;

    const fields = [];
    const params = [];

    if (updates.name !== undefined) {
      fields.push('name = ?');
      params.push(String(updates.name).trim());
    }
    if (updates.email !== undefined) {
      fields.push('email = ?');
      params.push(String(updates.email).trim().toLowerCase());
    }
    if (updates.role !== undefined) {
      fields.push('role = ?');
      params.push(updates.role);
    }
    if (updates.isActive !== undefined) {
      fields.push('is_active = ?');
      params.push(updates.isActive ? 1 : 0);
    }

    if (fields.length === 0) {
      return await this.findById(parsedId);
    }

    params.push(parsedId);
    const pool = getPool();

    try {
      await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, params);
      return await this.findById(parsedId);
    } catch (err) {
      if (err && err.code === 'ER_DUP_ENTRY') {
        throw new ConflictError('An account with this email already exists');
      }
      throw err;
    }
  },

  async list({ page = 1, limit = 20, role, isActive, search } = {}) {
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
    const offset = (safePage - 1) * safeLimit;

    const whereClauses = [];
    const params = [];

    if (role && ALLOWED_ROLES.includes(role)) {
      whereClauses.push('role = ?');
      params.push(role);
    }

    if (isActive === 'true' || isActive === true) {
      whereClauses.push('is_active = 1');
    } else if (isActive === 'false' || isActive === false) {
      whereClauses.push('is_active = 0');
    }

    if (search && typeof search === 'string' && search.trim()) {
      const pattern = `%${escapeLike(search.trim().slice(0, 100))}%`;
      whereClauses.push("(name LIKE ? ESCAPE '\\\\' OR email LIKE ? ESCAPE '\\\\')");
      params.push(pattern, pattern);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const [countRows, rows] = await Promise.all([
      query(`SELECT COUNT(*) AS total FROM users ${whereSql}`, params),
      query(
        `SELECT id, name, email, role, is_active, created_at, updated_at
         FROM users
         ${whereSql}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
        [...params, safeLimit, offset]
      )
    ]);

    const total = Number(countRows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    return {
      users: rows.map(serializeUser),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages,
        hasNextPage: safePage < totalPages,
        hasPrevPage: safePage > 1
      }
    };
  },

  async getSummaryCounts() {
    const rows = await query(
      `SELECT
         COUNT(*) AS totalUsers,
         COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS activeUsers,
         COALESCE(SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END), 0) AS inactiveUsers
       FROM users`
    );
    const row = rows[0] || {};
    return {
      totalUsers: Number(row.totalUsers || 0),
      activeUsers: Number(row.activeUsers || 0),
      inactiveUsers: Number(row.inactiveUsers || 0)
    };
  }
};

module.exports = {
  User,
  ROLES,
  ALLOWED_ROLES,
  EMAIL_REGEX
};
