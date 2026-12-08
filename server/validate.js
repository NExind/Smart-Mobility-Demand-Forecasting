const ROLES = ['Admin', 'Operator', 'Rider'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INT_ID_RE = /^[1-9]\d{0,18}$/;

class HttpError extends Error {
  constructor(status, message, code = 'REQUEST_ERROR', details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function parseId(raw) {
  const str = String(raw ?? '').trim();
  if (!INT_ID_RE.test(str)) {
    throw new HttpError(400, 'Invalid ID parameter', 'BAD_REQUEST');
  }
  const num = Number.parseInt(str, 10);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new HttpError(400, 'Invalid ID parameter', 'BAD_REQUEST');
  }
  return num;
}

function isValidDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isNum(val) {
  return val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val));
}

function validatePredictionBody(body = {}) {
  const errors = [];
  const date = typeof body.date === 'string' ? body.date.trim() : '';
  if (!isValidDate(date)) errors.push({ field: 'date', message: 'Valid YYYY-MM-DD date required' });

  const hour = Number(body.hour);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    errors.push({ field: 'hour', message: 'hour must be an integer between 0 and 23' });
  }

  const numFields = ['temperature', 'max_temperature', 'min_temperature', 'wind_speed', 'precipitation', 'humidity', 'sunshine'];
  const nums = {};
  for (const field of numFields) {
    if (!isNum(body[field])) {
      errors.push({ field, message: `${field} must be a valid number` });
    } else {
      nums[field] = Number(body[field]);
    }
  }

  if (nums.min_temperature > nums.max_temperature) {
    errors.push({ field: 'min_temperature', message: 'min_temperature cannot exceed max_temperature' });
  }
  if (nums.temperature < nums.min_temperature || nums.temperature > nums.max_temperature) {
    errors.push({ field: 'temperature', message: 'temperature must be between min and max temperature' });
  }
  if (nums.wind_speed < 0) errors.push({ field: 'wind_speed', message: 'wind_speed must be >= 0' });
  if (nums.precipitation < 0) errors.push({ field: 'precipitation', message: 'precipitation must be >= 0' });
  if (nums.humidity < 0 || nums.humidity > 100) errors.push({ field: 'humidity', message: 'humidity must be 0-100' });
  if (nums.sunshine < 0) errors.push({ field: 'sunshine', message: 'sunshine must be >= 0' });

  const weather = Number(body.weather);
  const season = Number(body.season);
  if (!isNum(body.weather) || !Number.isInteger(weather)) errors.push({ field: 'weather', message: 'weather must be an integer' });
  if (!isNum(body.season) || !Number.isInteger(season)) errors.push({ field: 'season', message: 'season must be an integer' });
  if (typeof body.is_holiday !== 'boolean') errors.push({ field: 'is_holiday', message: 'is_holiday must be a boolean' });

  // Validate optional paired coordinates
  const hasLat = body.latitude !== undefined && body.latitude !== null && String(body.latitude).trim() !== '';
  const hasLng = body.longitude !== undefined && body.longitude !== null && String(body.longitude).trim() !== '';
  let coords = { latitude: null, longitude: null };
  if (hasLat !== hasLng) {
    errors.push({ field: 'latitude', message: 'Both latitude and longitude must be provided together' });
  } else if (hasLat) {
    const lat = Number(body.latitude);
    const lng = Number(body.longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      errors.push({ field: 'latitude', message: 'latitude must be between -90 and 90' });
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      errors.push({ field: 'longitude', message: 'longitude must be between -180 and 180' });
    }
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      coords = { latitude: Number(lat.toFixed(6)), longitude: Number(lng.toFixed(6)) };
    }
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (body.title !== undefined && body.title !== null && typeof body.title !== 'string') {
    errors.push({ field: 'title', message: 'title must be a string' });
  } else if (title.length > 150) {
    errors.push({ field: 'title', message: 'title cannot exceed 150 characters' });
  }
  if (body.notes !== undefined && body.notes !== null && typeof body.notes !== 'string') {
    errors.push({ field: 'notes', message: 'notes must be a string' });
  } else if (notes.length > 2000) {
    errors.push({ field: 'notes', message: 'notes cannot exceed 2000 characters' });
  }

  let userId = null;
  if (body.userId !== undefined && body.userId !== null && String(body.userId).trim() !== '') {
    try {
      userId = parseId(body.userId);
    } catch {
      errors.push({ field: 'userId', message: 'userId must be a positive integer' });
    }
  }

  if (errors.length > 0) {
    throw new HttpError(400, 'Invalid prediction request input', 'BAD_REQUEST', errors);
  }

  return {
    payload: {
      date,
      hour,
      temperature: nums.temperature,
      max_temperature: nums.max_temperature,
      min_temperature: nums.min_temperature,
      wind_speed: nums.wind_speed,
      precipitation: nums.precipitation,
      humidity: nums.humidity,
      weather,
      sunshine: nums.sunshine,
      season,
      is_holiday: body.is_holiday
    },
    coords,
    title,
    notes,
    userId
  };
}

function validatePatchBody(body = {}) {
  const keys = Object.keys(body);
  const badKeys = keys.filter((k) => k !== 'title' && k !== 'notes');
  if (badKeys.length > 0) {
    throw new HttpError(400, `Only title and notes can be modified (disallowed: ${badKeys.join(', ')})`, 'BAD_REQUEST');
  }
  if (keys.length === 0) {
    throw new HttpError(400, 'Provide title or notes to update', 'BAD_REQUEST');
  }

  const updates = {};
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || body.title.trim().length > 150) {
      throw new HttpError(400, 'title must be a string up to 150 characters', 'BAD_REQUEST');
    }
    updates.title = body.title.trim();
  }
  if (body.notes !== undefined) {
    if (typeof body.notes !== 'string' || body.notes.trim().length > 2000) {
      throw new HttpError(400, 'notes must be a string up to 2000 characters', 'BAD_REQUEST');
    }
    updates.notes = body.notes.trim();
  }
  return updates;
}

function validateUserCreate(body = {}) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const role = body.role === undefined || body.role === '' ? 'Rider' : body.role;
  const isActive = body.isActive === undefined ? true : body.isActive;

  const errors = [];
  if (name.length < 2 || name.length > 100) errors.push({ field: 'name', message: 'Name must be 2-100 characters' });
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) errors.push({ field: 'email', message: 'Valid email is required' });
  if (!ROLES.includes(role)) errors.push({ field: 'role', message: `role must be one of: ${ROLES.join(', ')}` });
  if (typeof isActive !== 'boolean') errors.push({ field: 'isActive', message: 'isActive must be a boolean' });

  if (errors.length > 0) {
    throw new HttpError(400, 'Invalid user creation input', 'BAD_REQUEST', errors);
  }
  return { name, email, role, isActive };
}

function validateUserUpdate(body = {}) {
  const keys = Object.keys(body);
  const badKeys = keys.filter((k) => !['name', 'email', 'role'].includes(k));
  if (badKeys.length > 0 || keys.length === 0) {
    throw new HttpError(400, 'Provide valid name, email, or role fields to update', 'BAD_REQUEST');
  }

  const updates = {};
  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 100) throw new HttpError(400, 'Name must be 2-100 characters', 'BAD_REQUEST');
    updates.name = name;
  }
  if (body.email !== undefined) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) throw new HttpError(400, 'Valid email is required', 'BAD_REQUEST');
    updates.email = email;
  }
  if (body.role !== undefined) {
    if (!ROLES.includes(body.role)) throw new HttpError(400, `role must be one of: ${ROLES.join(', ')}`, 'BAD_REQUEST');
    updates.role = body.role;
  }
  return updates;
}

module.exports = {
  ROLES,
  HttpError,
  parseId,
  isValidDate,
  validatePredictionBody,
  validatePatchBody,
  validateUserCreate,
  validateUserUpdate
};
