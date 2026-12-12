const express = require('express');
const facultyAttendanceController = require('../controllers/facultyAttendanceController');
const facultyScoreController = require('../controllers/facultyScoreController');
const materialsController = require('../controllers/materialsController');
const { handleMaterialUpload } = require('../middleware/uploadMaterial');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePermission, requireRole } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(authenticate, requireRole('FACULTY'));

router.get('/attendance/workspace', requirePermission('attendance:mark'), facultyAttendanceController.getWorkspace);
router.post('/attendance/sessions', requirePermission('attendance:mark'), facultyAttendanceController.startSession);
router.get('/attendance/sessions/:id', requirePermission('attendance:mark'), facultyAttendanceController.getSession);
router.post('/attendance/sessions/:id/close', requirePermission('attendance:mark'), facultyAttendanceController.closeSession);
router.put('/attendance/sessions/:id/manual', requirePermission('attendance:mark'), facultyAttendanceController.saveManual);

router.get('/scores/subjects', requirePermission('scores:manage'), facultyScoreController.listSubjects);
router.get('/scores/:allocationId', requirePermission('scores:manage'), facultyScoreController.getScoreSheet);
router.put('/scores/:allocationId/draft', requirePermission('scores:manage'), facultyScoreController.saveDraft);
router.post('/scores/:allocationId/notify', requirePermission('scores:manage'), facultyScoreController.saveAndNotify);
router.post('/scores/:allocationId/submit', requirePermission('scores:manage'), facultyScoreController.submitScores);
router.post('/scores/:allocationId/reopen', requirePermission('scores:manage'), facultyScoreController.reopenScores);

router.get('/materials', requirePermission('drive:read'), materialsController.listFacultyMaterials);
router.post('/materials', requirePermission('drive:manage'), handleMaterialUpload('file'), materialsController.uploadFacultyMaterial);
router.put('/materials/:id', requirePermission('drive:manage'), handleMaterialUpload('file'), materialsController.updateFacultyMaterial);
router.delete('/materials/:id', requirePermission('drive:manage'), materialsController.deleteFacultyMaterial);
router.get('/materials/:id/download', requirePermission('drive:read'), materialsController.downloadFacultyMaterial);

module.exports = router;
