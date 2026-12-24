const { AppError, asyncHandler } = require('../middleware/errorHandler');
const hodScoreService = require('../services/hodScoreService');

function parsePositiveInt(value, field = 'id') {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a positive integer.`, { field });
  }
  return num;
}

function ipOf(req) {
  return req.ipAddress || req.ip || null;
}

function parseNonNegativeInt(value, field = 'offset') {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0) {
    throw new AppError(400, 'VALIDATION_ERROR', `${field} must be a non-negative integer.`, { field });
  }
  return num;
}

const listQueue = asyncHandler(async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
  const termId = req.query.termId ? parsePositiveInt(req.query.termId, 'termId') : null;
  const semester = req.query.semester ? parsePositiveInt(req.query.semester, 'semester') : null;
  const divisionId = req.query.divisionId
    ? parsePositiveInt(req.query.divisionId, 'divisionId')
    : null;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const limit = req.query.limit ? parsePositiveInt(req.query.limit, 'limit') : null;
  const offset = req.query.offset !== undefined && req.query.offset !== ''
    ? parseNonNegativeInt(req.query.offset, 'offset')
    : 0;
  res.json(
    await hodScoreService.listApprovalQueue(req.user.id, {
      status,
      termId,
      semester,
      divisionId,
      q,
      limit,
      offset,
    })
  );
});

const getDetail = asyncHandler(async (req, res) => {
  const scopeId = parsePositiveInt(req.params.scopeId, 'scopeId');
  res.json(await hodScoreService.getApprovalDetail(req.user.id, scopeId));
});

const approve = asyncHandler(async (req, res) => {
  const scopeId = parsePositiveInt(req.params.scopeId, 'scopeId');
  res.json(await hodScoreService.approveScores(req.user.id, scopeId, req.body || {}, ipOf(req)));
});

const returnToFaculty = asyncHandler(async (req, res) => {
  const scopeId = parsePositiveInt(req.params.scopeId, 'scopeId');
  res.json(await hodScoreService.returnScores(req.user.id, scopeId, req.body || {}, ipOf(req)));
});

module.exports = {
  approve,
  getDetail,
  listQueue,
  returnToFaculty,
};
