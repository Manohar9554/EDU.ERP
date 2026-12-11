const { asyncHandler } = require('../middleware/errorHandler');
const hodService = require('../services/hodService');

const getDashboard = asyncHandler(async (req, res) => {
  res.json(await hodService.getDashboard(req.user.id));
});

module.exports = {
  getDashboard,
};
