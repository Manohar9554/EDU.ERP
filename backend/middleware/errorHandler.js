class AppError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function notFoundHandler(req, _res, next) {
  next(new AppError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
}

function mapPgError(err) {
  if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || err.code === '28P01' || err.code === '3D000') {
    return new AppError(
      503,
      'DATABASE_UNAVAILABLE',
      'Database is not reachable. Start PostgreSQL, configure backend/.env, and run npm run migrate && npm run seed.'
    );
  }

  switch (err.code) {
    case '23505':
      return new AppError(409, 'CONFLICT', 'A record with those unique details already exists.', {
        constraint: err.constraint || null,
      });
    case '23503':
      return new AppError(400, 'REFERENCE_ERROR', 'Referenced record does not exist or cannot be removed while in use.', {
        constraint: err.constraint || null,
      });
    case '23514':
      return new AppError(400, 'VALIDATION_ERROR', 'Input violates database constraints.', {
        constraint: err.constraint || null,
      });
    case '22P02':
      return new AppError(400, 'INVALID_INPUT', 'Malformed input parameter.');
    default:
      return null;
  }
}

function errorHandler(err, _req, res, _next) {
  let normalized = err;

  if (!(normalized instanceof AppError)) {
    if (normalized?.name === 'TokenExpiredError') {
      normalized = new AppError(401, 'TOKEN_EXPIRED', 'Session token expired.');
    } else if (normalized?.name === 'JsonWebTokenError') {
      normalized = new AppError(401, 'INVALID_TOKEN', 'Invalid authentication token.');
    } else if (normalized?.type === 'entity.parse.failed') {
      normalized = new AppError(400, 'INVALID_JSON', 'Malformed JSON request body.');
    } else if (normalized?.code) {
      normalized = mapPgError(normalized) || normalized;
    }
  }

  const status = normalized instanceof AppError ? normalized.status : 500;
  const code = normalized instanceof AppError ? normalized.code : 'INTERNAL_ERROR';
  const message =
    status >= 500 && process.env.NODE_ENV === 'production'
      ? 'An unexpected server error occurred.'
      : normalized?.message || 'An unexpected server error occurred.';

  if (status >= 500) {
    console.error('[error]', err);
  }

  const payload = {
    error: {
      code,
      message,
    },
  };

  if (normalized instanceof AppError && normalized.details) {
    payload.error.details = normalized.details;
  }

  res.status(status).json(payload);
}

module.exports = {
  AppError,
  asyncHandler,
  notFoundHandler,
  errorHandler,
};
