const assert = require('node:assert/strict');
const test = require('node:test');
const { AppError } = require('../middleware/errorHandler');
const { createRateLimiter } = require('../middleware/rateLimit');

function fakeRes(statusCode = 200) {
  return {
    statusCode,
    headers: {},
    finishHandler: null,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = String(value);
    },
    on(event, handler) {
      if (event === 'finish') this.finishHandler = handler;
    },
    finish() {
      if (this.finishHandler) this.finishHandler();
    },
  };
}

function run(limiter, req, res) {
  let captured;
  limiter(req, res, (err) => {
    captured = err;
  });
  return captured;
}

test('createRateLimiter blocks requests beyond the limit', () => {
  const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 2,
    keyGenerator: () => 'block-test',
  });

  assert.equal(run(limiter, {}, fakeRes()), undefined);
  assert.equal(run(limiter, {}, fakeRes()), undefined);

  const res = fakeRes();
  const err = run(limiter, {}, res);

  assert.ok(err instanceof AppError);
  assert.equal(err.status, 429);
  assert.equal(err.code, 'TOO_MANY_ATTEMPTS');
  assert.equal(res.headers['retry-after'] !== undefined, true);
  assert.equal(res.headers['x-ratelimit-remaining'], '0');
});

test('resetOnSuccess clears the bucket after a successful response', () => {
  const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 2,
    keyGenerator: () => 'success-test',
    resetOnSuccess: true,
  });

  run(limiter, {}, fakeRes(401));
  const successRes = fakeRes(200);
  assert.equal(run(limiter, {}, successRes), undefined);
  successRes.finish();

  assert.equal(run(limiter, {}, fakeRes()), undefined);
  assert.equal(run(limiter, {}, fakeRes()), undefined);

  const err = run(limiter, {}, fakeRes());
  assert.ok(err instanceof AppError);
  assert.equal(err.status, 429);
});

test('createRateLimiter rejects invalid configuration', () => {
  assert.throws(() => createRateLimiter({ windowMs: 0, max: 1 }), /windowMs/);
  assert.throws(() => createRateLimiter({ windowMs: 1000, max: 0 }), /max/);
});
