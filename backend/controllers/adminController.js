const { AppError, asyncHandler } = require('../middleware/errorHandler');
const adminService = require('../services/adminService');
const {
  ensureObject,
  optionalInt,
  optionalString,
  requireBoolean,
  requireEmail,
  requireInt,
  requireString,
} = require('../utils/validate');

function actorMeta(req) {
  return {
    id: req.user.id,
    role: req.user.role,
    ipAddress: req.ipAddress || req.ip,
  };
}

function parseIdParam(raw) {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1) {
    throw new AppError(400, 'INVALID_INPUT', 'Invalid numeric resource ID.');
  }
  return num;
}

const getOverview = asyncHandler(async (_req, res) => {
  res.json(await adminService.getOverview());
});

const listRoles = asyncHandler(async (_req, res) => {
  res.json({ roles: await adminService.listRoles() });
});

const listPermissions = asyncHandler(async (_req, res) => {
  res.json({ permissions: await adminService.listPermissions() });
});

const updateRolePermissions = asyncHandler(async (req, res) => {
  const roleId = parseIdParam(req.params.id);
  const body = ensureObject(req.body);
  if (!Array.isArray(body.permissions) || !body.permissions.every((p) => typeof p === 'string')) {
    throw new AppError(400, 'VALIDATION_ERROR', 'permissions must be an array of permission codes.');
  }
  const updated = await adminService.updateRolePermissions(roleId, body.permissions, actorMeta(req));
  res.json({ role: updated });
});

const listDepartments = asyncHandler(async (_req, res) => {
  res.json({ departments: await adminService.listDepartments() });
});

const createDepartment = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const data = {
    code: requireString(body, 'code', { min: 2, max: 20, upper: true }),
    name: requireString(body, 'name', { min: 2, max: 120 }),
    hodUserId: optionalInt(body, 'hodUserId'),
  };
  const created = await adminService.createDepartment(data, actorMeta(req));
  res.status(201).json({ department: created });
});

const updateDepartment = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  const body = ensureObject(req.body);
  const data = {
    code: requireString(body, 'code', { min: 2, max: 20, upper: true }),
    name: requireString(body, 'name', { min: 2, max: 120 }),
    hodUserId: optionalInt(body, 'hodUserId'),
  };
  res.json({ department: await adminService.updateDepartment(id, data, actorMeta(req)) });
});

const deleteDepartment = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  res.json(await adminService.deleteDepartment(id, actorMeta(req)));
});

const listAcademicYears = asyncHandler(async (_req, res) => {
  res.json({ academicYears: await adminService.listAcademicYears() });
});

const createAcademicYear = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const data = {
    label: requireString(body, 'label', { min: 4, max: 20 }),
    startsOn: optionalString(body, 'startsOn', { max: 20 }),
    endsOn: optionalString(body, 'endsOn', { max: 20 }),
    isActive: body.isActive === undefined ? false : requireBoolean(body, 'isActive'),
  };
  res.status(201).json({ academicYear: await adminService.createAcademicYear(data, actorMeta(req)) });
});

const updateAcademicYear = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  const body = ensureObject(req.body);
  const data = {
    label: requireString(body, 'label', { min: 4, max: 20 }),
    startsOn: optionalString(body, 'startsOn', { max: 20 }),
    endsOn: optionalString(body, 'endsOn', { max: 20 }),
    isActive: body.isActive === undefined ? false : requireBoolean(body, 'isActive'),
  };
  res.json({ academicYear: await adminService.updateAcademicYear(id, data, actorMeta(req)) });
});

const deleteAcademicYear = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  res.json(await adminService.deleteAcademicYear(id, actorMeta(req)));
});

const listAcademicTerms = asyncHandler(async (_req, res) => {
  res.json({ terms: await adminService.listAcademicTerms() });
});

const activateAcademicTerm = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const termId = requireInt(body, 'termId');
  res.json({ term: await adminService.activateAcademicTerm(termId, actorMeta(req)) });
});

const listPrograms = asyncHandler(async (_req, res) => {
  res.json({ programs: await adminService.listPrograms() });
});

const createProgram = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const data = {
    departmentId: requireInt(body, 'departmentId'),
    code: requireString(body, 'code', { min: 2, max: 24, upper: true }),
    name: requireString(body, 'name', { min: 2, max: 80 }),
    totalSemesters: requireInt(body, 'totalSemesters', { min: 1, max: 12 }),
  };
  res.status(201).json({ program: await adminService.createProgram(data, actorMeta(req)) });
});

const updateProgram = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  const body = ensureObject(req.body);
  const data = {
    departmentId: requireInt(body, 'departmentId'),
    code: requireString(body, 'code', { min: 2, max: 24, upper: true }),
    name: requireString(body, 'name', { min: 2, max: 80 }),
    totalSemesters: requireInt(body, 'totalSemesters', { min: 1, max: 12 }),
  };
  res.json({ program: await adminService.updateProgram(id, data, actorMeta(req)) });
});

const deleteProgram = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  res.json(await adminService.deleteProgram(id, actorMeta(req)));
});

const listDivisions = asyncHandler(async (req, res) => {
  const programId = req.query.programId ? parseIdParam(req.query.programId) : null;
  const semester = req.query.semester ? parseIdParam(req.query.semester) : null;
  res.json({ divisions: await adminService.listDivisions({ programId, semester }) });
});

const createDivision = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const data = {
    programId: requireInt(body, 'programId'),
    academicYearId: optionalInt(body, 'academicYearId'),
    semester: requireInt(body, 'semester', { min: 1, max: 12 }),
    name: requireString(body, 'name', { min: 1, max: 30 }),
    stream: optionalString(body, 'stream', { max: 40 }) || '',
  };
  res.status(201).json({ division: await adminService.createDivision(data, actorMeta(req)) });
});

const deleteDivision = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  res.json(await adminService.deleteDivision(id, actorMeta(req)));
});

const createTeachingGroup = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const groupType = requireString(body, 'groupType', { min: 3, max: 24, upper: true });
  if (!['DIVISION_CORE', 'LAB_BATCH', 'ELECTIVE_GROUP'].includes(groupType)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'groupType must be DIVISION_CORE, LAB_BATCH, or ELECTIVE_GROUP.');
  }
  const data = {
    divisionId: requireInt(body, 'divisionId'),
    code: requireString(body, 'code', { min: 1, max: 32, upper: true }),
    groupType,
    maxStudents: optionalInt(body, 'maxStudents'),
    roomCode: optionalString(body, 'roomCode', { max: 20, upper: true }),
  };
  res.status(201).json({ teachingGroup: await adminService.createTeachingGroup(data, actorMeta(req)) });
});

const deleteTeachingGroup = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  res.json(await adminService.deleteTeachingGroup(id, actorMeta(req)));
});

const listSubjects = asyncHandler(async (req, res) => {
  const programId = req.query.programId ? parseIdParam(req.query.programId) : null;
  const semester = req.query.semester ? parseIdParam(req.query.semester) : null;
  const admissionBatch = optionalString(req.query, 'admissionBatch', { max: 16 });
  res.json({ subjects: await adminService.listSubjects({ programId, semester, admissionBatch }) });
});

function parseSubjectPayload(body) {
  return {
    code: requireString(body, 'code', { min: 2, max: 24, upper: true }),
    name: requireString(body, 'name', { min: 2, max: 120 }),
    departmentId: requireInt(body, 'departmentId'),
    programId: requireInt(body, 'programId'),
    semester: requireInt(body, 'semester', { min: 1, max: 12 }),
    credits: optionalInt(body, 'credits', { min: 0, max: 12 }),
    isElective: body.isElective === undefined ? false : requireBoolean(body, 'isElective'),
    examPattern: optionalString(body, 'examPattern', { max: 24 }) || optionalString(body, 'profileCode', { max: 24 }),
    courseType: optionalString(body, 'courseType', { max: 16, upper: true }) || 'MAJOR',
    lectureCredits: optionalInt(body, 'lectureCredits', { min: 0, max: 12 }),
    practicalCredits: optionalInt(body, 'practicalCredits', { min: 0, max: 12 }),
    lectureHours: optionalInt(body, 'lectureHours', { min: 0, max: 24 }),
    practicalHours: optionalInt(body, 'practicalHours', { min: 0, max: 24 }),
    hasPractical:
      body.hasPractical === undefined || body.hasPractical === null
        ? undefined
        : requireBoolean(body, 'hasPractical'),
    ceMax: optionalInt(body, 'ceMax', { min: 25, max: 50 }),
    seeMax: optionalInt(body, 'seeMax', { min: 25, max: 50 }),
    totalMarks: optionalInt(body, 'totalMarks', { min: 50, max: 100 }),
    admissionBatch: optionalString(body, 'admissionBatch', { max: 16 }),
    sourceDocument: optionalString(body, 'sourceDocument', { max: 120 }),
  };
}

const createSubject = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const data = parseSubjectPayload(body);
  res.status(201).json({ subject: await adminService.createSubject(data, actorMeta(req)) });
});

const updateSubject = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  const body = ensureObject(req.body);
  const data = parseSubjectPayload(body);
  res.json({ subject: await adminService.updateSubject(id, data, actorMeta(req)) });
});

const deleteSubject = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  res.json(await adminService.deleteSubject(id, actorMeta(req)));
});

const listUsers = asyncHandler(async (req, res) => {
  const role = typeof req.query.role === 'string' ? req.query.role : null;
  const query = typeof req.query.q === 'string' ? req.query.q : '';
  res.json({ users: await adminService.listUsers({ role, query }) });
});

const createUser = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const data = {
    name: requireString(body, 'name', { min: 2, max: 120 }),
    email: requireEmail(body, 'email'),
    password: requireString(body, 'password', { min: 6, max: 128 }),
    roleCode: requireString(body, 'roleCode', { min: 2, max: 32, upper: true }),
    isActive: body.isActive === undefined ? true : requireBoolean(body, 'isActive'),
    shortCode: optionalString(body, 'shortCode', { max: 16, upper: true }),
    departmentId: optionalInt(body, 'departmentId'),
    designation: optionalString(body, 'designation', { max: 80 }),
    maxWeeklyHours: optionalInt(body, 'maxWeeklyHours', { min: 1, max: 48 }),
    rollNumber: optionalString(body, 'rollNumber', { max: 30, upper: true }),
    programId: optionalInt(body, 'programId'),
    semester: optionalInt(body, 'semester', { min: 1, max: 12 }),
    divisionId: optionalInt(body, 'divisionId'),
    teachingGroupId: optionalInt(body, 'teachingGroupId'),
    phone: optionalString(body, 'phone', { max: 20 }),
  };
  res.status(201).json({ user: await adminService.createUser(data, actorMeta(req)) });
});

const updateUser = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  const body = ensureObject(req.body);
  const data = {
    name: optionalString(body, 'name', { max: 120 }),
    email: body.email !== undefined ? requireEmail(body, 'email') : null,
    roleCode: optionalString(body, 'roleCode', { max: 32, upper: true }),
    isActive: body.isActive !== undefined ? requireBoolean(body, 'isActive') : undefined,
    password: optionalString(body, 'password', { max: 128 }),
  };
  if (data.password && data.password.length < 6) {
    throw new AppError(400, 'VALIDATION_ERROR', 'password must be at least 6 characters.');
  }
  res.json({ user: await adminService.updateUser(id, data, actorMeta(req)) });
});

const deleteUser = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  res.json(await adminService.deleteUser(id, actorMeta(req)));
});

const listAllocations = asyncHandler(async (req, res) => {
  const programId = req.query.programId ? parseIdParam(req.query.programId) : null;
  const semester = req.query.semester ? parseIdParam(req.query.semester) : null;
  const facultyId = req.query.facultyId ? parseIdParam(req.query.facultyId) : null;
  res.json({ allocations: await adminService.listAllocations({ programId, semester, facultyId }) });
});

const createAllocation = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const data = {
    academicYearId: optionalInt(body, 'academicYearId'),
    facultyId: requireInt(body, 'facultyId'),
    subjectId: requireInt(body, 'subjectId'),
    divisionId: requireInt(body, 'divisionId'),
    teachingGroupId: optionalInt(body, 'teachingGroupId'),
    roomCode: optionalString(body, 'roomCode', { max: 20, upper: true }),
    weeklyHours: body.weeklyHours === undefined ? 4 : requireInt(body, 'weeklyHours', { min: 1, max: 24 }),
  };
  res.status(201).json({ allocation: await adminService.createAllocation(data, actorMeta(req)) });
});

const updateAllocation = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  const body = ensureObject(req.body);
  const data = {
    academicYearId: optionalInt(body, 'academicYearId'),
    facultyId: requireInt(body, 'facultyId'),
    subjectId: requireInt(body, 'subjectId'),
    divisionId: requireInt(body, 'divisionId'),
    teachingGroupId: optionalInt(body, 'teachingGroupId'),
    roomCode: optionalString(body, 'roomCode', { max: 20, upper: true }),
    weeklyHours: body.weeklyHours === undefined ? 4 : requireInt(body, 'weeklyHours', { min: 1, max: 24 }),
  };
  res.json({ allocation: await adminService.updateAllocation(id, data, actorMeta(req)) });
});

const deleteAllocation = asyncHandler(async (req, res) => {
  const id = parseIdParam(req.params.id);
  res.json(await adminService.deleteAllocation(id, actorMeta(req)));
});

const listAuditLogs = asyncHandler(async (req, res) => {
  res.json({ auditLogs: await adminService.listAuditLogs({ limit: req.query.limit }) });
});

module.exports = {
  getOverview,
  listRoles,
  listPermissions,
  updateRolePermissions,
  listDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  listAcademicYears,
  createAcademicYear,
  updateAcademicYear,
  deleteAcademicYear,
  listAcademicTerms,
  activateAcademicTerm,
  listPrograms,
  createProgram,
  updateProgram,
  deleteProgram,
  listDivisions,
  createDivision,
  deleteDivision,
  createTeachingGroup,
  deleteTeachingGroup,
  listSubjects,
  createSubject,
  updateSubject,
  deleteSubject,
  listUsers,
  createUser,
  updateUser,
  deleteUser,
  listAllocations,
  createAllocation,
  updateAllocation,
  deleteAllocation,
  listAuditLogs,
};
