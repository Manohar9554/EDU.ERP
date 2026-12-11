const express = require('express');
const studentController = require('../controllers/studentController');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePermission, requireRole } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(authenticate);

router.get('/overview', requireRole('STUDENT'), studentController.getOverview);
router.get('/profile', requireRole('STUDENT'), studentController.getProfile);
router.get('/attendance', requirePermission('attendance:read_own'), studentController.getAttendance);
router.get('/results', requirePermission('scores:read_own'), studentController.getResults);

module.exports = router;
