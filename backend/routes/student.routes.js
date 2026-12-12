const express = require('express');
const studentController = require('../controllers/studentController');
const materialsController = require('../controllers/materialsController');
const notificationController = require('../controllers/notificationController');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePermission, requireRole } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(authenticate);

router.get('/overview', requireRole('STUDENT'), studentController.getOverview);
router.get('/profile', requireRole('STUDENT'), studentController.getProfile);
router.get('/attendance', requirePermission('attendance:read_own'), studentController.getAttendance);
router.post('/attendance/qr-scan', requireRole('STUDENT'), requirePermission('attendance:read_own'), studentController.scanQrAttendance);
router.get('/results', requirePermission('scores:read_own'), studentController.getResults);
router.get('/materials', requirePermission('drive:read'), materialsController.listStudentMaterials);
router.get('/materials/:id/download', requirePermission('drive:read'), materialsController.downloadStudentMaterial);

router.get('/notifications', requireRole('STUDENT'), requirePermission('notice:read'), notificationController.listNotifications);
router.get('/notifications/:id/detail', requireRole('STUDENT'), requirePermission('notice:read'), notificationController.getNotificationDetail);
router.post('/notifications/:id/read', requireRole('STUDENT'), requirePermission('notice:read'), notificationController.markRead);
router.post('/notifications/read-all', requireRole('STUDENT'), requirePermission('notice:read'), notificationController.markAllRead);

module.exports = router;
