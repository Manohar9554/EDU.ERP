const { AppError, asyncHandler } = require('../middleware/errorHandler');
const hodAssignmentService = require('../services/hodAssignmentService');
const {
  ensureObject,
  optionalInt,
  optionalString,
  requireInt,
} = require('../utils/validate');
const { normalizeTermFilter } = require('../utils/academicTerm');

function parseId(value, field = 'id') {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a positive integer.`, { field });
  }
  return num;
}

function actorMeta(req) {
  return {
    id: req.user.id,
    role: req.user.role,
    ipAddress: req.ipAddress || req.ip || null,
  };
}

const getMeta = asyncHandler(async (req, res) => {
  const term = req.query.term ? normalizeTermFilter(req.query.term) : null;
  res.json(await hodAssignmentService.getMeta(req.user.id, { term }));
});

const listAllocations = asyncHandler(async (req, res) => {
  const programId = req.query.programId ? parseId(req.query.programId, 'programId') : null;
  const semester = req.query.semester ? parseId(req.query.semester, 'semester') : null;
  const facultyId = req.query.facultyId ? parseId(req.query.facultyId, 'facultyId') : null;
  const query =
    typeof req.query.q === 'string'
      ? req.query.q
      : typeof req.query.query === 'string'
        ? req.query.query
        : '';
  const term = normalizeTermFilter(req.query.term);
  const status = typeof req.query.status === 'string' ? req.query.status : 'ACTIVE';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'semester';
  const order = typeof req.query.order === 'string' ? req.query.order : 'asc';

  res.json(
    await hodAssignmentService.listAllocations(req.user.id, {
      term,
      status,
      programId,
      semester,
      facultyId,
      query,
      sort,
      order,
    })
  );
});

const createAllocation = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const data = {
    academicYearId: optionalInt(body, 'academicYearId'),
    term: optionalString(body, 'term', { max: 8, upper: true }),
    facultyId: requireInt(body, 'facultyId'),
    subjectId: requireInt(body, 'subjectId'),
    divisionId: requireInt(body, 'divisionId'),
    teachingGroupId: optionalInt(body, 'teachingGroupId'),
    roomCode: optionalString(body, 'roomCode', { max: 20, upper: true }),
    weeklyHours:
      body.weeklyHours === undefined ? 4 : requireInt(body, 'weeklyHours', { min: 1, max: 24 }),
    role: optionalString(body, 'role', { max: 20, upper: true }) || 'PRIMARY',
  };

  res.status(201).json(await hodAssignmentService.createAllocation(data, actorMeta(req)));
});

const updateAllocation = asyncHandler(async (req, res) => {
  const allocationId = parseId(req.params.id);
  const body = ensureObject(req.body);
  const data = {};

  if (body.academicYearId !== undefined) data.academicYearId = optionalInt(body, 'academicYearId');
  if (body.term !== undefined) data.term = optionalString(body, 'term', { max: 8, upper: true });
  if (body.facultyId !== undefined) data.facultyId = requireInt(body, 'facultyId');
  if (body.subjectId !== undefined) data.subjectId = requireInt(body, 'subjectId');
  if (body.divisionId !== undefined) data.divisionId = requireInt(body, 'divisionId');
  if (body.teachingGroupId !== undefined) data.teachingGroupId = optionalInt(body, 'teachingGroupId');
  if (body.roomCode !== undefined) data.roomCode = optionalString(body, 'roomCode', { max: 20, upper: true });
  if (body.weeklyHours !== undefined) {
    data.weeklyHours = requireInt(body, 'weeklyHours', { min: 1, max: 24 });
  }
  if (body.role !== undefined) {
    data.role = optionalString(body, 'role', { max: 20, upper: true });
  }

  res.json(await hodAssignmentService.updateAllocation(allocationId, data, actorMeta(req)));
});

const deleteAllocation = asyncHandler(async (req, res) => {
  const allocationId = parseId(req.params.id);
  res.json(await hodAssignmentService.deleteAllocation(allocationId, actorMeta(req)));
});

module.exports = {
  createAllocation,
  deleteAllocation,
  getMeta,
  listAllocations,
  updateAllocation,
};
