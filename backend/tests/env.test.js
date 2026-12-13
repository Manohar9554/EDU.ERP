const assert = require('node:assert/strict');
const test = require('node:test');
const { validateRuntimeConfig } = require('../config/env');

const VALID_ENV = {
  NODE_ENV: 'development',
  PORT: '5000',
  CLIENT_URL: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://user:pass@db.example.test/erp',
  JWT_SECRET: 'a'.repeat(64),
  JWT_REFRESH_SECRET: 'b'.repeat(64),
};

test('validateRuntimeConfig accepts a complete configuration', () => {
  assert.doesNotThrow(() => validateRuntimeConfig({ ...VALID_ENV }));
});

test('validateRuntimeConfig reports every missing required key', () => {
  assert.throws(
    () => validateRuntimeConfig({ NODE_ENV: 'development' }),
    /PORT, CLIENT_URL, DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET/
  );
});

test('validateRuntimeConfig rejects an invalid port and client URL', () => {
  assert.throws(
    () => validateRuntimeConfig({ ...VALID_ENV, PORT: 'not-a-port' }),
    /PORT must be an integer/
  );
  assert.throws(
    () => validateRuntimeConfig({ ...VALID_ENV, PORT: '70000' }),
    /PORT must be an integer/
  );
  assert.throws(
    () => validateRuntimeConfig({ ...VALID_ENV, CLIENT_URL: 'not-a-url' }),
    /CLIENT_URL must be an absolute URL/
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
        JWT_REFRESH_SECRET: 'CHANGE_ME_TO_A_LONG_RANDOM_REFRESH_SECRET_IN_PRODUCTION',
      }),
    /JWT_REFRESH_SECRET must be a strong random secret/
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
