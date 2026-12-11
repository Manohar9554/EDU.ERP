const { AppError, asyncHandler } = require('../middleware/errorHandler');
const attendanceSessionService = require('../services/attendanceSessionService');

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

const getOverview = asyncHandler(async (req, res) => {
  res.json(await attendanceSessionService.getAttendanceOverview(req.user.id));
});

const updateGeofence = asyncHandler(async (req, res) => {
  const data = await attendanceSessionService.updateDepartmentGeofence(
    req.user.id,
    req.body || {},
    ipOf(req)
  );
  res.json({ geofence: data });
});

const startSession = asyncHandler(async (req, res) => {
  const data = await attendanceSessionService.startSession(
    req.user.id,
    req.body || {},
    ipOf(req)
  );
  res.status(201).json(data);
});

const getSession = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'sessionId');
  res.json(await attendanceSessionService.getSessionDetail(req.user.id, id));
});

const closeSession = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'sessionId');
  const markUnscannedAbsent = Boolean(req.body?.markUnscannedAbsent);
  res.json(
    await attendanceSessionService.closeSession(
      req.user.id,
      id,
      { markUnscannedAbsent },
      ipOf(req)
    )
  );
});

const saveManual = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'sessionId');
  res.json(
    await attendanceSessionService.saveManualAttendance(
      req.user.id,
      id,
      req.body?.records,
      ipOf(req)
    )
  );
});

module.exports = {
  getOverview,
  updateGeofence,
  startSession,
  getSession,
  closeSession,
  saveManual,
};
