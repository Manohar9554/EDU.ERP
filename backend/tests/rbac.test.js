const assert = require('node:assert/strict');
const test = require('node:test');
const { AppError, errorHandler } = require('../middleware/errorHandler');
const { requirePermission, requireRole } = require('../middleware/roleMiddleware');

test('requirePermission grants access when all permissions exist', () => {
  const guard = requirePermission('allocation:create');
  let passedErr = 'not-called';
  guard(
    { user: { role: 'SUPER_ADMIN', permissions: ['allocation:read', 'allocation:create'] } },
    {},
    (err) => {
      passedErr = err;
    }
  );
  assert.equal(passedErr, undefined);
});

test('requirePermission denies access with 403 when permission is missing', () => {
  const guard = requirePermission('attendance:mark');
  let captured = null;
  guard(
    { user: { role: 'SUPER_ADMIN', permissions: ['user:create', 'allocation:create'] } },
    {},
    (err) => {
      captured = err;
    }
  );
  assert.ok(captured instanceof AppError);
  assert.equal(captured.status, 403);
  assert.equal(captured.code, 'FORBIDDEN');
});

test('requireRole blocks unauthorized roles with 403', () => {
  const guard = requireRole('SUPER_ADMIN');
  let captured = null;
  guard({ user: { role: 'STUDENT', permissions: [] } }, {}, (err) => {
    captured = err;
  });
  assert.ok(captured instanceof AppError);
  assert.equal(captured.status, 403);
});

test('errorHandler returns consistent JSON error shape', () => {
  let statusCode = null;
  let jsonBody = null;
  const res = {
    status(s) {
      statusCode = s;
      return this;
    },
    json(b) {
      jsonBody = b;
    },
  };
  errorHandler(new AppError(400, 'VALIDATION_ERROR', 'Bad payload', { field: 'email' }), {}, res, () => {});
  assert.equal(statusCode, 400);
  assert.deepEqual(jsonBody, {
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Bad payload',
      details: { field: 'email' },
    },
  });
});
