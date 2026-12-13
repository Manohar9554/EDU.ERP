const REQUIRED_KEYS = [
  'PORT',
  'CLIENT_URL',
  'DATABASE_URL',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
];
const MIN_PRODUCTION_SECRET_LENGTH = 32;

/**
 * Fails fast on missing or unsafe configuration instead of failing later
 * on the first login attempt.
 */
function validateRuntimeConfig(env = process.env) {
  const missing = REQUIRED_KEYS.filter((key) => !String(env[key] || '').trim());
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}. ` +
        'Copy backend/.env.example to backend/.env and fill in the values.'
    );
  }

  const port = Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  try {
    new URL(env.CLIENT_URL);
  } catch {
    throw new Error('CLIENT_URL must be an absolute URL, e.g. http://localhost:5173.');
  }

  if (env.NODE_ENV === 'production') {
    for (const key of ['JWT_SECRET', 'JWT_REFRESH_SECRET']) {
      const value = String(env[key]);
      const normalized = value.toLowerCase();
      if (
        normalized.includes('change-me') ||
        normalized.includes('change_me') ||
        value.length < MIN_PRODUCTION_SECRET_LENGTH
      ) {
        throw new Error(
          `${key} must be a strong random secret of at least ${MIN_PRODUCTION_SECRET_LENGTH} characters when NODE_ENV=production.`
        );
      }
    }
  }
}

module.exports = { validateRuntimeConfig };
