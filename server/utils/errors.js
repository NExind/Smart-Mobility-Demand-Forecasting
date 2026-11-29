class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = undefined) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

class BadRequestError extends AppError {
  constructor(message = 'Bad request', details = undefined) {
    super(message, 400, 'BAD_REQUEST', details);
  }
}

class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to perform this action') {
    super(message, 403, 'FORBIDDEN');
  }
}

class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 404, 'NOT_FOUND');
  }
}

class ConflictError extends AppError {
  constructor(message = 'Resource already exists') {
    super(message, 409, 'CONFLICT');
  }
}

class ValidationError extends AppError {
  constructor(message = 'Validation failed', details = undefined) {
    super(message, 422, 'VALIDATION_ERROR', details);
  }
}

class BadGatewayError extends AppError {
  constructor(message = 'Invalid response from ML service', details = undefined) {
    super(message, 502, 'ML_INVALID_RESPONSE', details);
  }
}

class ServiceUnavailableError extends AppError {
  constructor(message = 'ML service unavailable') {
    super(message, 503, 'ML_SERVICE_UNAVAILABLE');
  }
}

class GatewayTimeoutError extends AppError {
  constructor(message = 'ML service request timed out') {
    super(message, 504, 'ML_SERVICE_TIMEOUT');
  }
}

function asyncHandler(fn) {
  return function wrappedAsyncHandler(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = {
  AppError,
  BadRequestError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  ValidationError,
  BadGatewayError,
  ServiceUnavailableError,
  GatewayTimeoutError,
  asyncHandler
};
