const assert = require('node:assert/strict');
const test = require('node:test');
const { validateRuntimeConfig } = require('../config/env');

const VALID_ENV = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/erp',
  JWT_SECRET: 'a'.repeat(64),
  JWT_REFRESH_SECRET: 'b'.repeat(64),
};

test('validateRuntimeConfig accepts a complete configuration', () => {
  assert.doesNotThrow(() => validateRuntimeConfig({ ...VALID_ENV }));
});

test('validateRuntimeConfig reports every missing required key', () => {
  assert.throws(
    () => validateRuntimeConfig({ NODE_ENV: 'development' }),
    /DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET/
  );
});

test('validateRuntimeConfig rejects placeholder secrets in production', () => {
  assert.throws(
    () =>
      validateRuntimeConfig({
        ...VALID_ENV,
        NODE_ENV: 'production',
        JWT_SECRET: 'change-me-to-a-long-random-access-secret-in-production',
      }),
    /JWT_SECRET must be a strong random secret/
  );

  assert.throws(
    () =>
      validateRuntimeConfig({
        ...VALID_ENV,
        NODE_ENV: 'production',
        JWT_REFRESH_SECRET: 'short',
      }),
    /JWT_REFRESH_SECRET must be a strong random secret/
  );
});
