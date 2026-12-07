const { config } = require('../config/env');
const { AppError, NotFoundError } = require('../utils/errors');

function notFoundHandler(req, _res, next) {
  next(new NotFoundError(`Endpoint ${req.method} ${req.originalUrl} not found`));
}

function errorHandler(err, _req, res, _next) {
  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An unexpected server error occurred';
  let details;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err && err.code === 'ER_DUP_ENTRY') {
    statusCode = 409;
    code = 'DUPLICATE_KEY';
    message = 'A record with this unique value already exists';
  } else if (err && err.code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Database constraint check failed';
  } else if (err && (err.code === 'ER_NO_REFERENCED_ROW_2' || err.code === 'ER_ROW_IS_REFERENCED_2')) {
    statusCode = 409;
    code = 'FOREIGN_KEY_CONFLICT';
    message = 'Referenced record constraint prevented this database operation';
  } else if (err && err.type === 'entity.parse.failed') {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Malformed JSON request body';
  }

  if (statusCode >= 500 && !config.isTest) {
    console.error(`[API Error] ${code} (${statusCode}): ${err && err.message ? err.message : message}`);
  }

  const payload = {
    success: false,
    error: {
      code,
      message
    }
  };

  if (details !== undefined) {
    payload.error.details = details;
  }

  res.status(statusCode).json(payload);
}

module.exports = {
  notFoundHandler,
  errorHandler
};
