const { asyncHandler } = require('../middleware/errorHandler');
const attendanceSessionService = require('../services/attendanceSessionService');
const studentService = require('../services/studentService');

const getOverview = asyncHandler(async (req, res) => {
  res.json(await studentService.getOverview(req.user.id));
});

const getProfile = asyncHandler(async (req, res) => {
  res.json(await studentService.getProfile(req.user.id));
});

const getAttendance = asyncHandler(async (req, res) => {
  res.json(await studentService.getAttendance(req.user.id));
});

const scanQrAttendance = asyncHandler(async (req, res) => {
  const result = await attendanceSessionService.submitStudentQrScan(
    req.user.id,
    req.body || {},
    req.ipAddress || req.ip || null
  );
  res.json(result);
});

const getResults = asyncHandler(async (req, res) => {
  const { year, semester, session } = req.query;
  res.json(
    await studentService.getResults(req.user.id, {
      year: typeof year === 'string' ? year : null,
      semester: typeof semester === 'string' ? semester : null,
      session: typeof session === 'string' ? session : null,
    })
  );
});

const getInternalMarks = asyncHandler(async (req, res) => {
  res.json(await studentService.getInternalMarks(req.user.id));
});

module.exports = {
  getOverview,
  getProfile,
  getAttendance,
  scanQrAttendance,
  getResults,
  getInternalMarks,
};
