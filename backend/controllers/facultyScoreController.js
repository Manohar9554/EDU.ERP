const { AppError, asyncHandler } = require('../middleware/errorHandler');
const facultyScoreService = require('../services/facultyScoreService');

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

const listSubjects = asyncHandler(async (req, res) => {
  res.json(await facultyScoreService.listAssignedScoreSubjects(req.user.id));
});

const getScoreSheet = asyncHandler(async (req, res) => {
  const allocationId = parseId(req.params.allocationId, 'allocationId');
  res.json(await facultyScoreService.getScoreSheetDetail(req.user.id, allocationId));
});

const saveDraft = asyncHandler(async (req, res) => {
  const allocationId = parseId(req.params.allocationId, 'allocationId');
  res.json(await facultyScoreService.saveScoreDraft(req.user.id, allocationId, req.body || {}, ipOf(req)));
});

const saveAndNotify = asyncHandler(async (req, res) => {
  const allocationId = parseId(req.params.allocationId, 'allocationId');
  res.json(await facultyScoreService.saveAndNotifyScoreDraft(req.user.id, allocationId, req.body || {}, ipOf(req)));
});

const submitScores = asyncHandler(async (req, res) => {
  const allocationId = parseId(req.params.allocationId, 'allocationId');
  res.json(await facultyScoreService.submitScoreSheet(req.user.id, allocationId, req.body || {}, ipOf(req)));
});

const reopenScores = asyncHandler(async (req, res) => {
  const allocationId = parseId(req.params.allocationId, 'allocationId');
  res.json(await facultyScoreService.reopenScoreSheet(req.user.id, allocationId, ipOf(req)));
});

module.exports = {
  listSubjects,
  getScoreSheet,
  saveDraft,
  saveAndNotify,
  submitScores,
  reopenScores,
};
