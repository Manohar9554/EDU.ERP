const { AppError, asyncHandler } = require('../middleware/errorHandler');
const hodTimetableService = require('../services/hodTimetableService');

function parseId(value, field = 'id') {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a positive integer.`, { field });
  }
  return num;
}

function ipOf(req) {
  return req.ipAddress || req.ip || null;
}

const getWorkspace = asyncHandler(async (req, res) => {
  const programId = req.query.programId ? parseId(req.query.programId, 'programId') : null;
  const semester = req.query.semester ? parseId(req.query.semester, 'semester') : null;
  const divisionId = req.query.divisionId ? parseId(req.query.divisionId, 'divisionId') : null;
  const facultyId = req.query.facultyId ? parseId(req.query.facultyId, 'facultyId') : null;

  res.json(
    await hodTimetableService.getTimetableWorkspace(req.user.id, {
      programId,
      semester,
      divisionId,
      facultyId,
    })
  );
});

const createSlot = asyncHandler(async (req, res) => {
  const result = await hodTimetableService.createSlot(req.user.id, req.body || {}, ipOf(req));
  res.status(201).json(result);
});

const updateSlot = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'slotId');
  res.json(await hodTimetableService.updateSlot(req.user.id, id, req.body || {}, ipOf(req)));
});

const deleteSlot = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'slotId');
  res.json(await hodTimetableService.deleteSlot(req.user.id, id, ipOf(req)));
});

const publishTimetable = asyncHandler(async (req, res) => {
  res.json(await hodTimetableService.publishTimetable(req.user.id, ipOf(req)));
});

module.exports = {
  getWorkspace,
  createSlot,
  updateSlot,
  deleteSlot,
  publishTimetable,
};
