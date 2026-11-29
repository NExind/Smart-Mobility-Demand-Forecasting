const mongoose = require('mongoose');
const { ALLOWED_ROLES, EMAIL_REGEX } = require('../models/User');
const { BadRequestError, ForbiddenError } = require('../utils/errors');

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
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

function validateObjectId(paramName = 'id') {
  return function checkObjectId(req, _res, next) {
    const id = req.params[paramName];
    if (!id || !OBJECT_ID_REGEX.test(id) || !mongoose.isValidObjectId(id)) {
      return next(new BadRequestError(`Invalid ${paramName} parameter`));
    }
    return next();
  };
}

function validateRegisterInput(req, _res, next) {
  const body = req.body || {};

  if (body.role !== undefined && body.role !== 'Rider') {
    return next(
      new ForbiddenError(
        'Public registration cannot assign privileged roles. Only Rider accounts can be self-registered.'
      )
    );
  }

  const errors = [];
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (name.length < 2 || name.length > 100) {
    errors.push({ field: 'name', message: 'Name must be between 2 and 100 characters' });
  }

  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    errors.push({ field: 'email', message: 'A valid email address is required' });
  }

  if (password.length < 8 || password.length > 128) {
    errors.push({ field: 'password', message: 'Password must be between 8 and 128 characters' });
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Invalid registration input', errors));
  }

  req.validatedRegister = { name, email, password };
  return next();
}

function validateLoginInput(req, _res, next) {
  const body = req.body || {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  const errors = [];
  if (!email || !EMAIL_REGEX.test(email)) {
    errors.push({ field: 'email', message: 'A valid email address is required' });
  }
  if (!password) {
    errors.push({ field: 'password', message: 'Password is required' });
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Invalid login credentials format', errors));
  }

  req.validatedLogin = { email, password };
  return next();
}

function validateUpdateProfileInput(req, _res, next) {
  const body = req.body || {};
  const disallowed = Object.keys(body).filter(
    (key) => !['name', 'currentPassword', 'newPassword'].includes(key)
  );

  if (disallowed.length > 0) {
    return next(
      new BadRequestError(
        `Fields not editable through profile endpoint: ${disallowed.join(', ')}`
      )
    );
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

  if (body.newPassword !== undefined || body.currentPassword !== undefined) {
    if (typeof body.currentPassword !== 'string' || !body.currentPassword) {
      errors.push({ field: 'currentPassword', message: 'Current password is required to change password' });
    }
    if (typeof body.newPassword !== 'string' || body.newPassword.length < 8 || body.newPassword.length > 128) {
      errors.push({ field: 'newPassword', message: 'New password must be between 8 and 128 characters' });
    }
    updates.currentPassword = body.currentPassword;
    updates.newPassword = body.newPassword;
  }

  if (Object.keys(updates).length === 0 && errors.length === 0) {
    return next(new BadRequestError('No valid profile update fields provided'));
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Invalid profile update input', errors));
  }

  req.validatedProfileUpdate = updates;
  return next();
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
    }
  };
}

function validatePredictionInput(req, _res, next) {
  const body = req.body || {};
  const { errors, payload } = validateMLFeaturesPayload(body);

  let title = '';
  let notes = '';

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

  if (errors.length > 0) {
    return next(new BadRequestError('Invalid prediction request input', errors));
  }

  req.validatedPredictionPayload = payload;
  req.validatedPredictionMeta = { title, notes };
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
    const trimmedId = q.userId.trim();
    if (!OBJECT_ID_REGEX.test(trimmedId) || !mongoose.isValidObjectId(trimmedId)) {
      return next(new BadRequestError('Invalid userId filter'));
    }
    userId = trimmedId;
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

function validateRiderEstimateInput(req, _res, next) {
  const { errors, payload } = validateMLFeaturesPayload(req.body || {});
  if (errors.length > 0) {
    return next(new BadRequestError('Invalid forecast estimate input', errors));
  }
  req.validatedPredictionPayload = payload;
  return next();
}

module.exports = {
  validateObjectId,
  validateRegisterInput,
  validateLoginInput,
  validateUpdateProfileInput,
  validatePredictionInput,
  validateRiderEstimateInput,
  validateHistoryPatchInput,
  validatePredictionListQuery,
  validateAdminRoleUpdate,
  validateAdminStatusUpdate
};
