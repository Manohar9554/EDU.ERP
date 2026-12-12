const { AppError, asyncHandler } = require('../middleware/errorHandler');
const notificationService = require('../services/notificationService');

function parseId(value, field = 'id') {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a positive integer.`, { field });
  }
  return num;
}

const listNotifications = asyncHandler(async (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category : 'all';
  res.json(await notificationService.listStudentNotifications(req.user.id, { category }));
});

const getNotificationDetail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'notificationId');
  res.json(await notificationService.getStudentNotificationDetail(req.user.id, id));
});

const markRead = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'notificationId');
  res.json(await notificationService.markNotificationRead(req.user.id, id));
});

const markAllRead = asyncHandler(async (req, res) => {
  res.json(await notificationService.markAllNotificationsRead(req.user.id));
});

module.exports = {
  listNotifications,
  getNotificationDetail,
  markRead,
  markAllRead,
};
