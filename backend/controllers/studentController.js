const { asyncHandler } = require('../middleware/errorHandler');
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

module.exports = {
  getOverview,
  getProfile,
  getAttendance,
  getResults,
};
