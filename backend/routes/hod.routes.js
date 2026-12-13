const express = require('express');
const hodController = require('../controllers/hodController');
const hodAssignmentController = require('../controllers/hodAssignmentController');
const hodAttendanceController = require('../controllers/hodAttendanceController');
const hodFacultyController = require('../controllers/hodFacultyController');
const hodTimetableController = require('../controllers/hodTimetableController');
const hodScoreController = require('../controllers/hodScoreController');
const materialsController = require('../controllers/materialsController');
const { handleMaterialUpload } = require('../middleware/uploadMaterial');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePermission, requireRole } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(authenticate, requireRole('HOD'));

router.get('/dashboard', requirePermission('analytics:hod:read'), hodController.getDashboard);

router.get('/faculty', requirePermission('user:read'), hodFacultyController.listFaculty);
router.post('/faculty', requirePermission('user:create'), hodFacultyController.createFaculty);
router.put('/faculty/:id', requirePermission('user:update'), hodFacultyController.updateFaculty);

router.get('/assignments/meta', requirePermission('allocation:read'), hodAssignmentController.getMeta);
router.get('/assignments', requirePermission('allocation:read'), hodAssignmentController.listAllocations);
router.post('/assignments', requirePermission('allocation:create'), hodAssignmentController.createAllocation);
router.put('/assignments/:id', requirePermission('allocation:update'), hodAssignmentController.updateAllocation);
router.delete('/assignments/:id', requirePermission('allocation:delete'), hodAssignmentController.deleteAllocation);

router.get('/attendance/overview', requirePermission('attendance:read'), hodAttendanceController.getOverview);
router.put('/attendance/geofence', requirePermission('attendance:mark'), hodAttendanceController.updateGeofence);
router.post('/attendance/sessions', requirePermission('attendance:mark'), hodAttendanceController.startSession);
router.get('/attendance/sessions/:id', requirePermission('attendance:read'), hodAttendanceController.getSession);
router.post('/attendance/sessions/:id/close', requirePermission('attendance:mark'), hodAttendanceController.closeSession);
router.put('/attendance/sessions/:id/manual', requirePermission('attendance:mark'), hodAttendanceController.saveManual);

router.get('/timetable', requirePermission('timetable:read'), hodTimetableController.getWorkspace);
router.post('/timetable', requirePermission('timetable:create'), hodTimetableController.createSlot);
router.put('/timetable/:id', requirePermission('timetable:update'), hodTimetableController.updateSlot);
router.delete('/timetable/:id', requirePermission('timetable:delete'), hodTimetableController.deleteSlot);
router.post('/timetable/publish', requirePermission('timetable:publish'), hodTimetableController.publishTimetable);

router.get('/materials', requirePermission('drive:read'), materialsController.listFacultyMaterials);
router.post('/materials', requirePermission('drive:manage'), handleMaterialUpload('file'), materialsController.uploadFacultyMaterial);
router.put('/materials/:id', requirePermission('drive:manage'), handleMaterialUpload('file'), materialsController.updateFacultyMaterial);
router.delete('/materials/:id', requirePermission('drive:manage'), materialsController.deleteFacultyMaterial);
router.get('/materials/:id/download', requirePermission('drive:read'), materialsController.downloadFacultyMaterial);

router.get('/enrollments', requirePermission('user:read', 'division:read'), hodController.listEnrollments);
router.get('/enrollments/:studentId/history', requirePermission('user:read', 'division:read'), hodController.getEnrollmentHistory);
router.post('/enrollments/reassign-division', requirePermission('user:update', 'division:update'), hodController.reassignDivision);

router.get('/scores/queue', requirePermission('scores:verify'), hodScoreController.listQueue);
router.get('/scores/:scopeId', requirePermission('scores:verify'), hodScoreController.getDetail);
router.post('/scores/:scopeId/approve', requirePermission('scores:verify'), hodScoreController.approve);
router.post('/scores/:scopeId/return', requirePermission('scores:verify'), hodScoreController.returnToFaculty);

module.exports = router;
