const express = require('express');
const adminController = require('../controllers/adminController');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePermission } = require('../middleware/roleMiddleware');
const { handleStudentCsvUpload } = require('../middleware/uploadStudentCsv');

const router = express.Router();

// Every Admin route requires a valid JWT access token + explicit permission flag.
router.use(authenticate);

router.get('/overview', requirePermission('admin:overview:read'), adminController.getOverview);

router.get('/roles', requirePermission('rbac:read'), adminController.listRoles);
router.get('/permissions', requirePermission('rbac:read'), adminController.listPermissions);
router.put('/roles/:id/permissions', requirePermission('rbac:manage'), adminController.updateRolePermissions);

router.get('/departments', requirePermission('department:read'), adminController.listDepartments);
router.post('/departments', requirePermission('department:create'), adminController.createDepartment);
router.put('/departments/:id', requirePermission('department:update'), adminController.updateDepartment);
router.delete('/departments/:id', requirePermission('department:delete'), adminController.deleteDepartment);

router.get('/academic-years', requirePermission('academic_year:read'), adminController.listAcademicYears);
router.post('/academic-years', requirePermission('academic_year:create'), adminController.createAcademicYear);
router.put('/academic-years/:id', requirePermission('academic_year:update'), adminController.updateAcademicYear);
router.delete('/academic-years/:id', requirePermission('academic_year:delete'), adminController.deleteAcademicYear);

router.get('/terms', requirePermission('term:manage'), adminController.listAcademicTerms);
router.put('/terms/active', requirePermission('term:manage'), adminController.activateAcademicTerm);

router.get('/programs', requirePermission('program:read'), adminController.listPrograms);
router.post('/programs', requirePermission('program:create'), adminController.createProgram);
router.put('/programs/:id', requirePermission('program:update'), adminController.updateProgram);
router.delete('/programs/:id', requirePermission('program:delete'), adminController.deleteProgram);

router.get('/divisions', requirePermission('division:read'), adminController.listDivisions);
router.post('/divisions', requirePermission('division:create'), adminController.createDivision);
router.put('/divisions/:id', requirePermission('division:update'), adminController.updateDivision);
router.delete('/divisions/:id', requirePermission('division:delete'), adminController.deleteDivision);
router.post('/teaching-groups', requirePermission('division:create'), adminController.createTeachingGroup);
router.delete('/teaching-groups/:id', requirePermission('division:delete'), adminController.deleteTeachingGroup);

router.get('/subjects', requirePermission('subject:read'), adminController.listSubjects);
router.post('/subjects', requirePermission('subject:create'), adminController.createSubject);
router.put('/subjects/:id', requirePermission('subject:update'), adminController.updateSubject);
router.delete('/subjects/:id', requirePermission('subject:delete'), adminController.deleteSubject);

router.get('/users', requirePermission('user:read'), adminController.listUsers);
router.post('/users', requirePermission('user:create'), adminController.createUser);
router.put('/users/:id', requirePermission('user:update'), adminController.updateUser);
router.post('/users/bulk-delete', requirePermission('user:delete'), adminController.deleteUsers);
router.delete('/users/:id', requirePermission('user:delete'), adminController.deleteUser);

// Bulk student onboarding: dry-run preview and an all-or-nothing CSV commit.
router.post(
  '/students/import/preview',
  requirePermission('user:create'),
  handleStudentCsvUpload('file'),
  adminController.previewStudentImport
);
router.post(
  '/students/import',
  requirePermission('user:create'),
  handleStudentCsvUpload('file'),
  adminController.importStudents
);

// Permission-gated Class Allocation CRUD (write access can later move to HOD by seed change only).
router.get('/allocations', requirePermission('allocation:read'), adminController.listAllocations);
router.post('/allocations', requirePermission('allocation:create'), adminController.createAllocation);
router.put('/allocations/:id', requirePermission('allocation:update'), adminController.updateAllocation);
router.delete('/allocations/:id', requirePermission('allocation:delete'), adminController.deleteAllocation);

router.get('/audit-logs', requirePermission('audit:read'), adminController.listAuditLogs);
router.get('/workload-settings', requirePermission('academic_year:read'), adminController.listWorkloadSettings);
router.put('/workload-settings', requirePermission('term:manage'), adminController.updateWorkloadSettings);

router.get('/enrollments', requirePermission('user:read', 'division:read'), adminController.listEnrollments);
router.get('/enrollments/:studentId/history', requirePermission('user:read', 'division:read'), adminController.getEnrollmentHistory);
router.post('/enrollments/promote/preview', requirePermission('user:update'), adminController.previewPromotion);
router.post('/enrollments/promote', requirePermission('user:update'), adminController.promoteStudents);
router.post('/enrollments/reassign-division', requirePermission('user:update', 'division:update'), adminController.reassignDivision);

module.exports = router;
