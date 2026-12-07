const { ALLOWED_ROLES, EMAIL_REGEX, ROLES } = require('../models/User');
const { BadRequestError } = require('../utils/errors');

const INT_ID_REGEX = /^[1-9]\d{0,18}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateStr) {
  if (!DATE_REGEX.test(dateStr)) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

function isFiniteNumber(val) {
  return typeof val === 'number' && Number.isFinite(val);
}

function parsePositiveIntId(raw) {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
    return raw;
  }
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (!INT_ID_REGEX.test(str)) return null;
  const num = Number.parseInt(str, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function validateIntId(paramName = 'id') {
  return function checkIntId(req, _res, next) {
    const parsed = parsePositiveIntId(req.params[paramName]);
    if (parsed === null) {
      return next(new BadRequestError(`Invalid ${paramName} parameter`));
    }
    return next();
  };
}

function validateAdminUserCreate(req, _res, next) {
  const body = req.body || {};
  const errors = [];

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const role = body.role === undefined || body.role === '' ? ROLES.RIDER : body.role;
  const isActive = body.isActive === undefined ? true : body.isActive;

  if (name.length < 2 || name.length > 100) {
    errors.push({ field: 'name', message: 'Name must be between 2 and 100 characters' });
  }

  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    errors.push({ field: 'email', message: 'A valid email address is required' });
  }

  if (!ALLOWED_ROLES.includes(role)) {
    errors.push({ field: 'role', message: `role must be one of: ${ALLOWED_ROLES.join(', ')}` });
  }

  if (typeof isActive !== 'boolean') {
    errors.push({ field: 'isActive', message: 'isActive must be a boolean' });
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Invalid user creation input', errors));
  }

  req.validatedAdminUserCreate = { name, email, role, isActive };
  return next();
}

function validateAdminUserUpdate(req, _res, next) {
  const body = req.body || {};
  const keys = Object.keys(body);
  const allowed = ['name', 'email', 'role'];
  const disallowed = keys.filter((key) => !allowed.includes(key));

  if (disallowed.length > 0) {
    return next(
      new BadRequestError(`Fields not editable via user update endpoint: ${disallowed.join(', ')}`)
    );
  }

  if (keys.length === 0) {
    return next(new BadRequestError('Provide at least one of name, email, or role to update'));
  }

  const updates = {};
  const errors = [];

  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 100) {
      errors.push({ field: 'name', message: 'Name must be between 2 and 100 characters' });
    } else {
      updates.name = name;
    }
  }

  if (body.email !== undefined) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
      errors.push({ field: 'email', message: 'A valid email address is required' });
    } else {
      updates.email = email;
    }
  }

  if (body.role !== undefined) {
    if (!ALLOWED_ROLES.includes(body.role)) {
      errors.push({ field: 'role', message: `role must be one of: ${ALLOWED_ROLES.join(', ')}` });
    } else {
      updates.role = body.role;
    }
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Invalid user update input', errors));
  }

  req.validatedAdminUserUpdate = updates;
  return next();
}

function validateCoordinatePair(body, errors) {
  const hasLat = body.latitude !== undefined && body.latitude !== null && String(body.latitude).trim() !== '';
  const hasLng = body.longitude !== undefined && body.longitude !== null && String(body.longitude).trim() !== '';

  if (!hasLat && !hasLng) {
    return { latitude: null, longitude: null };
  }

  if (hasLat !== hasLng) {
    errors.push({
      field: hasLat ? 'longitude' : 'latitude',
      message: 'Both latitude and longitude must be provided together'
    });
    return { latitude: null, longitude: null };
  }

  const lat = Number(body.latitude);
  const lng = Number(body.longitude);

  if (!isFiniteNumber(lat) || lat < -90 || lat > 90) {
    errors.push({ field: 'latitude', message: 'latitude must be a valid number between -90 and 90' });
  }
  if (!isFiniteNumber(lng) || lng < -180 || lng > 180) {
    errors.push({ field: 'longitude', message: 'longitude must be a valid number between -180 and 180' });
  }

  if (!isFiniteNumber(lat) || !isFiniteNumber(lng)) {
    return { latitude: null, longitude: null };
  }

  return {
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6))
  };
}

function validateMLFeaturesPayload(rawBody) {
  const body = rawBody || {};
  const errors = [];

  const date = typeof body.date === 'string' ? body.date.trim() : '';
  if (!isValidCalendarDate(date)) {
    errors.push({ field: 'date', message: 'date must be a valid YYYY-MM-DD calendar date' });
  }

  const hour = Number(body.hour);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    errors.push({ field: 'hour', message: 'hour must be an integer between 0 and 23' });
  }

  const numericFields = [
    'temperature',
    'max_temperature',
    'min_temperature',
    'wind_speed',
    'precipitation',
    'humidity',
    'sunshine'
  ];

  const nums = {};
  for (const field of numericFields) {
    if (body[field] === undefined || body[field] === null || body[field] === '') {
      errors.push({ field, message: `${field} is required` });
      continue;
    }
    const parsed = Number(body[field]);
    if (!isFiniteNumber(parsed)) {
      errors.push({ field, message: `${field} must be a finite number` });
    } else {
      nums[field] = parsed;
    }
  }

  if (
    isFiniteNumber(nums.min_temperature) &&
    isFiniteNumber(nums.max_temperature) &&
    nums.min_temperature > nums.max_temperature
  ) {
    errors.push({
      field: 'min_temperature',
      message: 'min_temperature must not exceed max_temperature'
    });
  }

  if (
    isFiniteNumber(nums.temperature) &&
    isFiniteNumber(nums.min_temperature) &&
    isFiniteNumber(nums.max_temperature) &&
    (nums.temperature < nums.min_temperature || nums.temperature > nums.max_temperature)
  ) {
    errors.push({
      field: 'temperature',
      message: 'temperature must be between min_temperature and max_temperature'
    });
  }

  if (isFiniteNumber(nums.wind_speed) && nums.wind_speed < 0) {
    errors.push({ field: 'wind_speed', message: 'wind_speed must be >= 0' });
  }

  if (isFiniteNumber(nums.precipitation) && nums.precipitation < 0) {
    errors.push({ field: 'precipitation', message: 'precipitation must be >= 0' });
  }

  if (isFiniteNumber(nums.humidity) && (nums.humidity < 0 || nums.humidity > 100)) {
    errors.push({ field: 'humidity', message: 'humidity must be between 0 and 100' });
  }

  if (isFiniteNumber(nums.sunshine) && nums.sunshine < 0) {
    errors.push({ field: 'sunshine', message: 'sunshine must be >= 0' });
  }

  const weather = Number(body.weather);
  if (body.weather === undefined || body.weather === null || body.weather === '' || !Number.isInteger(weather)) {
    errors.push({ field: 'weather', message: 'weather must be an integer code' });
  }

  const season = Number(body.season);
  if (body.season === undefined || body.season === null || body.season === '' || !Number.isInteger(season)) {
    errors.push({ field: 'season', message: 'season must be an integer code (0-3)' });
  }

  if (typeof body.is_holiday !== 'boolean') {
    errors.push({ field: 'is_holiday', message: 'is_holiday must be a boolean' });
  }

  const coordinates = validateCoordinatePair(body, errors);

  if (errors.length > 0) {
    return { errors };
  }

  return {
    errors: [],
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
    coordinates
  };
}

function validatePredictionInput(req, _res, next) {
  const body = req.body || {};
  const { errors, payload, coordinates } = validateMLFeaturesPayload(body);

  let title = '';
  let notes = '';
  let userId;

  if (body.title !== undefined && body.title !== null) {
    if (typeof body.title !== 'string') {
      errors.push({ field: 'title', message: 'title must be a string' });
    } else {
      title = body.title.trim();
      if (title.length > 150) {
        errors.push({ field: 'title', message: 'title cannot exceed 150 characters' });
      }
    }
  }

  if (body.notes !== undefined && body.notes !== null) {
    if (typeof body.notes !== 'string') {
      errors.push({ field: 'notes', message: 'notes must be a string' });
    } else {
      notes = body.notes.trim();
      if (notes.length > 2000) {
        errors.push({ field: 'notes', message: 'notes cannot exceed 2000 characters' });
      }
    }
  }

  if (body.userId !== undefined && body.userId !== null && String(body.userId).trim() !== '') {
    const parsedUserId = parsePositiveIntId(typeof body.userId === 'number' ? body.userId : String(body.userId));
    if (parsedUserId === null) {
      errors.push({ field: 'userId', message: 'userId must be a positive integer' });
    } else {
      userId = parsedUserId;
    }
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Invalid prediction request input', errors));
  }

  req.validatedPredictionPayload = payload;
  req.validatedPredictionCoords = coordinates;
  req.validatedPredictionMeta = { title, notes, userId };
  return next();
}

function validateHistoryPatchInput(req, _res, next) {
  const body = req.body || {};
  const keys = Object.keys(body);

  const disallowed = keys.filter((key) => key !== 'title' && key !== 'notes');
  if (disallowed.length > 0) {
    return next(
      new BadRequestError(
        `Only title and notes can be modified. Disallowed field(s): ${disallowed.join(', ')}`
      )
    );
  }

  if (keys.length === 0) {
    return next(new BadRequestError('Provide at least one of title or notes to update'));
  }

  const updates = {};
  const errors = [];

  if (body.title !== undefined) {
    if (typeof body.title !== 'string') {
      errors.push({ field: 'title', message: 'title must be a string' });
    } else {
      const trimmed = body.title.trim();
      if (trimmed.length > 150) {
        errors.push({ field: 'title', message: 'title cannot exceed 150 characters' });
      } else {
        updates.title = trimmed;
      }
    }
  }

  if (body.notes !== undefined) {
    if (typeof body.notes !== 'string') {
      errors.push({ field: 'notes', message: 'notes must be a string' });
    } else {
      const trimmed = body.notes.trim();
      if (trimmed.length > 2000) {
        errors.push({ field: 'notes', message: 'notes cannot exceed 2000 characters' });
      } else {
        updates.notes = trimmed;
      }
    }
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Invalid prediction history update input', errors));
  }

  req.validatedHistoryPatch = updates;
  return next();
}

function validatePredictionListQuery(req, _res, next) {
  const q = req.query || {};
  const pageRaw = q.page !== undefined ? Number.parseInt(q.page, 10) : 1;
  const limitRaw = q.limit !== undefined ? Number.parseInt(q.limit, 10) : 10;

  if (!Number.isInteger(pageRaw) || pageRaw < 1) {
    return next(new BadRequestError('page must be a positive integer'));
  }

  if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > 100) {
    return next(new BadRequestError('limit must be an integer between 1 and 100'));
  }

  const date = typeof q.date === 'string' && q.date.trim() !== '' ? q.date.trim() : undefined;
  if (date && !isValidCalendarDate(date)) {
    return next(new BadRequestError('date filter must be a valid YYYY-MM-DD date'));
  }

  const startDate =
    typeof q.startDate === 'string' && q.startDate.trim() !== '' ? q.startDate.trim() : undefined;
  if (startDate && !isValidCalendarDate(startDate)) {
    return next(new BadRequestError('startDate filter must be a valid YYYY-MM-DD date'));
  }

  const endDate =
    typeof q.endDate === 'string' && q.endDate.trim() !== '' ? q.endDate.trim() : undefined;
  if (endDate && !isValidCalendarDate(endDate)) {
    return next(new BadRequestError('endDate filter must be a valid YYYY-MM-DD date'));
  }

  const demandProfileRaw = q.demandProfile ?? q.demand_profile;
  const demandProfile =
    typeof demandProfileRaw === 'string' && demandProfileRaw.trim() !== ''
      ? demandProfileRaw.trim()
      : undefined;

  const recommendation =
    typeof q.recommendation === 'string' && q.recommendation.trim() !== ''
      ? q.recommendation.trim()
      : undefined;

  const searchRaw = q.search ?? q.q;
  const search =
    typeof searchRaw === 'string' && searchRaw.trim() !== ''
      ? searchRaw.trim().slice(0, 150)
      : undefined;

  let userId;
  if (typeof q.userId === 'string' && q.userId.trim() !== '') {
    const parsedUserId = parsePositiveIntId(q.userId.trim());
    if (parsedUserId === null) {
      return next(new BadRequestError('Invalid userId filter'));
    }
    userId = parsedUserId;
  }

  req.validatedListQuery = {
    page: pageRaw,
    limit: limitRaw,
    date,
    startDate,
    endDate,
    demandProfile,
    recommendation,
    search,
    userId
  };

  return next();
}

function validateAdminRoleUpdate(req, _res, next) {
  const { role } = req.body || {};
  if (!role || !ALLOWED_ROLES.includes(role)) {
    return next(
      new BadRequestError(`role must be one of: ${ALLOWED_ROLES.join(', ')}`)
    );
  }
  req.validatedRoleUpdate = { role };
  return next();
}

function validateAdminStatusUpdate(req, _res, next) {
  const { isActive } = req.body || {};
  if (typeof isActive !== 'boolean') {
    return next(new BadRequestError('isActive must be a boolean'));
  }
  req.validatedStatusUpdate = { isActive };
  return next();
}

module.exports = {
  validateIntId,
  parsePositiveIntId,
  validateAdminUserCreate,
  validateAdminUserUpdate,
  validatePredictionInput,
  validateHistoryPatchInput,
  validatePredictionListQuery,
  validateAdminRoleUpdate,
  validateAdminStatusUpdate
};
