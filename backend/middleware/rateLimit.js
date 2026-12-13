const { AppError } = require('./errorHandler');

/**
 * Small in-memory fixed-window rate limiter.
 *
 * It intentionally has no external dependency. Buckets live per Node process,
 * so deployments with multiple API instances should enforce a shared limit at
 * the reverse proxy/API gateway as well.
 */
function createRateLimiter({
  windowMs,
  max,
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || 'unknown',
  code = 'TOO_MANY_ATTEMPTS',
  message = 'Too many attempts. Please try again later.',
  resetOnSuccess = false,
}) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new Error('createRateLimiter requires a positive windowMs.');
  }
  if (!Number.isFinite(max) || max <= 0) {
    throw new Error('createRateLimiter requires a positive max.');
  }

  const buckets = new Map();
  let nextSweepAt = Date.now() + windowMs;

  function sweep(now) {
    if (now < nextSweepAt) return;
    nextSweepAt = now + windowMs;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    sweep(now);

    const key = String(keyGenerator(req) || 'unknown');
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    const remaining = Math.max(0, max - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return next(
        new AppError(429, code, message, {
          retryAfterSeconds,
        })
      );
    }

    // Successful sign-ins should not consume the per-account budget.
    if (resetOnSuccess) {
      res.on('finish', () => {
        if (res.statusCode < 400 && buckets.get(key) === bucket) {
          buckets.delete(key);
        }
      });
    }

    return next();
  };
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function buildLoginLimiters(env = process.env) {
  const windowMinutes = positiveNumber(env.LOGIN_RATE_LIMIT_WINDOW_MINUTES, 15);
  const windowMs = windowMinutes * 60 * 1000;
  const accountMax = Math.floor(positiveNumber(env.LOGIN_RATE_LIMIT_MAX, 10));
  const ipMax = Math.floor(positiveNumber(env.LOGIN_RATE_LIMIT_IP_MAX, 100));

  return {
    perIp: createRateLimiter({
      windowMs,
      max: ipMax,
      message: `Too many sign-in attempts from this network. Try again in ${windowMinutes} minutes.`,
    }),
    perAccount: createRateLimiter({
      windowMs,
      max: accountMax,
      keyGenerator: (req) =>
        `${req.ip || req.socket?.remoteAddress || 'unknown'}|${String(req.body?.email || '')
          .trim()
          .toLowerCase()}`,
      message: `Too many sign-in attempts for this account. Try again in ${windowMinutes} minutes.`,
      resetOnSuccess: true,
    }),
  };
}

function buildQrScanLimiter(env = process.env) {
  const windowMinutes = positiveNumber(env.QR_SCAN_RATE_LIMIT_WINDOW_MINUTES, 1);
  const windowMs = windowMinutes * 60 * 1000;
  const max = Math.floor(positiveNumber(env.QR_SCAN_RATE_LIMIT_MAX, 10));

  return createRateLimiter({
    windowMs,
    max,
    code: 'TOO_MANY_QR_ATTEMPTS',
    keyGenerator: (req) =>
      `${req.user?.id || 'anon'}|${req.ip || req.socket?.remoteAddress || 'unknown'}`,
    message: `Too many QR attendance scan attempts. Please wait ${windowMinutes} minute(s) before trying again.`,
    resetOnSuccess: false,
  });
}

module.exports = {
  createRateLimiter,
  buildLoginLimiters,
  buildQrScanLimiter,
};
