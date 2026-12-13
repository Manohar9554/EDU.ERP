const { asyncHandler } = require('../middleware/errorHandler');
const authService = require('../services/authService');
const { ensureObject, requireEmail, requireString } = require('../utils/validate');

const login = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const identifier = requireString(body, 'email', { min: 1, max: 160 });
  const email = identifier.includes('@') ? requireEmail(body, 'email') : identifier.trim();
  const password = requireString(body, 'password', { min: 1, max: 128 });

  const { accessToken, refreshToken, user } = await authService.login({
    email,
    password,
    userAgent: req.get('user-agent'),
    ipAddress: req.ip || req.socket?.remoteAddress,
  });

  res.cookie(authService.REFRESH_COOKIE_NAME, refreshToken, authService.getRefreshCookieOptions());
  res.json({ accessToken, user });
});

const refresh = asyncHandler(async (req, res) => {
  const rawRefreshToken = req.cookies?.[authService.REFRESH_COOKIE_NAME];

  const { accessToken, refreshToken, user } = await authService.refreshSession({
    rawRefreshToken,
    userAgent: req.get('user-agent'),
    ipAddress: req.ip || req.socket?.remoteAddress,
  });

  res.cookie(authService.REFRESH_COOKIE_NAME, refreshToken, authService.getRefreshCookieOptions());
  res.json({ accessToken, user });
});

const logout = asyncHandler(async (req, res) => {
  const rawRefreshToken = req.cookies?.[authService.REFRESH_COOKIE_NAME];
  await authService.logout({
    rawRefreshToken,
    ipAddress: req.ip || req.socket?.remoteAddress,
  });

  const cookieOpts = authService.getRefreshCookieOptions();
  res.clearCookie(authService.REFRESH_COOKIE_NAME, {
    httpOnly: cookieOpts.httpOnly,
    sameSite: cookieOpts.sameSite,
    secure: cookieOpts.secure,
    path: cookieOpts.path,
  });
  res.json({ ok: true });
});

const changePassword = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const currentPassword = requireString(body, 'currentPassword', { min: 1, max: 128 });
  const newPassword = requireString(body, 'newPassword', { min: 6, max: 128 });

  await authService.changePassword({
    userId: req.user.id,
    currentPassword,
    newPassword,
    rawRefreshToken: req.cookies?.[authService.REFRESH_COOKIE_NAME],
    ipAddress: req.ip || req.socket?.remoteAddress,
  });

  res.json({ ok: true });
});

const me = asyncHandler(async (req, res) => {
  const user = await authService.getProfile(req.user.id);
  res.json({ user });
});

module.exports = {
  login,
  refresh,
  logout,
  changePassword,
  me,
};
