const { AppError, asyncHandler } = require('../middleware/errorHandler');
const hodService = require('../services/hodService');
const { resolveDepartmentId } = require('../services/hodFacultyService');
const enrollmentService = require('../services/enrollmentService');
const { ensureObject, optionalInt, optionalString, requireInt } = require('../utils/validate');

function parseIdParam(raw) {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1) {
    throw new AppError(400, 'INVALID_INPUT', 'Invalid numeric resource ID.');
  }
  return num;
}

const getDashboard = asyncHandler(async (req, res) => {
  res.json(await hodService.getDashboard(req.user.id));
});

const listEnrollments = asyncHandler(async (req, res) => {
  const departmentId = await resolveDepartmentId(req.user.id);
  if (!departmentId) return res.json({ enrollments: [] });
  const programId = req.query.programId ? parseIdParam(req.query.programId) : null;
  const semester = req.query.semester ? parseIdParam(req.query.semester) : null;
  const divisionId = req.query.divisionId ? parseIdParam(req.query.divisionId) : null;
  const status = typeof req.query.status === 'string' ? req.query.status : 'ACTIVE';
  return res.json({
    enrollments: await enrollmentService.listEnrollments({
      departmentId,
      programId,
      semester,
      divisionId,
      status,
    }),
  });
});

const getEnrollmentHistory = asyncHandler(async (req, res) => {
  const departmentId = await resolveDepartmentId(req.user.id);
  const studentId = parseIdParam(req.params.studentId);
  res.json(await enrollmentService.getStudentEnrollmentHistory(studentId, { departmentId }));
});

const reassignDivision = asyncHandler(async (req, res) => {
  const departmentId = await resolveDepartmentId(req.user.id);
  const body = ensureObject(req.body);
  const result = await enrollmentService.reassignDivision({
    actor: { id: req.user.id, role: req.user.role, ipAddress: req.ipAddress || req.ip },
    departmentId,
    studentProfileId: requireInt(body, 'studentProfileId'),
    targetDivisionId: requireInt(body, 'targetDivisionId'),
    targetTeachingGroupId: optionalInt(body, 'targetTeachingGroupId'),
    reason: optionalString(body, 'reason', { max: 400 }) || '',
  });
  res.status(201).json(result);
});

module.exports = {
  getDashboard,
  listEnrollments,
  getEnrollmentHistory,
  reassignDivision,
};
