const { AppError } = require('../middleware/errorHandler');

function ensureObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  return body;
}

function requireString(obj, field, { min = 1, max = 255, upper = false } = {}) {
  const raw = obj[field];
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} is required and must be a string.`, { field });
  }
  const trimmed = raw.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `${field} must be between ${min} and ${max} characters.`,
      { field }
    );
  }
  return upper ? trimmed.toUpperCase() : trimmed;
}

function optionalString(obj, field, { max = 255, upper = false } = {}) {
  const raw = obj[field];
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a string.`, { field });
  }
  const trimmed = raw.trim();
  if (trimmed.length > max) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be at most ${max} characters.`, { field });
  }
  return upper ? trimmed.toUpperCase() : trimmed;
}

function requireInt(obj, field, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const num = Number(obj[field]);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `${field} must be an integer between ${min} and ${max}.`,
      { field }
    );
  }
  return num;
}

function optionalInt(obj, field, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = obj[field];
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `${field} must be an integer between ${min} and ${max}.`,
      { field }
    );
  }
  return num;
}

function requireEmail(obj, field = 'email') {
  const val = requireString(obj, field, { min: 5, max: 160 }).toLowerCase();
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
  if (!ok) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a valid email address.`, { field });
  }
  return val;
}

function requireBoolean(obj, field) {
  if (typeof obj[field] !== 'boolean') {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a boolean.`, { field });
  }
  return obj[field];
}

module.exports = {
  ensureObject,
  requireString,
  optionalString,
  requireInt,
  optionalInt,
  requireEmail,
  requireBoolean,
};
