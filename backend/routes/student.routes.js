const express = require('express');
const studentController = require('../controllers/studentController');
const materialsController = require('../controllers/materialsController');
const notificationController = require('../controllers/notificationController');
const { authenticate } = require('../middleware/authMiddleware');
const { buildQrScanLimiter } = require('../middleware/rateLimit');
const { requirePermission, requireRole } = require('../middleware/roleMiddleware');

const router = express.Router();
const qrScanLimiter = buildQrScanLimiter();

router.use(authenticate);

router.get('/overview', requireRole('STUDENT'), studentController.getOverview);
router.get('/profile', requireRole('STUDENT'), studentController.getProfile);
router.get('/attendance', requireRole('STUDENT'), requirePermission('attendance:read_own'), studentController.getAttendance);
router.post(
  '/attendance/qr-scan',
  requireRole('STUDENT'),
  requirePermission('attendance:read_own'),
  qrScanLimiter,
  studentController.scanQrAttendance
);
router.get('/results', requireRole('STUDENT'), requirePermission('scores:read_own'), studentController.getResults);
router.get('/internal-marks', requireRole('STUDENT'), requirePermission('scores:read_own'), studentController.getInternalMarks);
router.get('/materials', requireRole('STUDENT'), requirePermission('drive:read'), materialsController.listStudentMaterials);
router.get('/materials/:id/download', requireRole('STUDENT'), requirePermission('drive:read'), materialsController.downloadStudentMaterial);

router.get('/notifications', requireRole('STUDENT'), requirePermission('notice:read'), notificationController.listNotifications);
router.get('/notifications/:id/detail', requireRole('STUDENT'), requirePermission('notice:read'), notificationController.getNotificationDetail);
router.post('/notifications/:id/read', requireRole('STUDENT'), requirePermission('notice:read'), notificationController.markRead);
router.post('/notifications/read-all', requireRole('STUDENT'), requirePermission('notice:read'), notificationController.markAllRead);

module.exports = router;
