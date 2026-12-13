const { asyncHandler, AppError } = require('../middleware/errorHandler');
const {
  ensureObject,
  optionalString,
  requireBoolean,
  requireEmail,
  requireInt,
  requireString,
} = require('../utils/validate');
const hodFacultyService = require('../services/hodFacultyService');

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

const listFaculty = asyncHandler(async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q : '';
  res.json(await hodFacultyService.listFaculty(req.user.id, query));
});

const createFaculty = asyncHandler(async (req, res) => {
  const body = ensureObject(req.body);
  const data = {
    name: requireString(body, 'name', { min: 2, max: 120 }),
    email: requireEmail(body, 'email'),
    password: requireString(body, 'password', { min: 6, max: 128 }),
    shortCode: requireString(body, 'shortCode', { max: 16, upper: true }),
    designation: body.designation === undefined ? null : requireString(body, 'designation', { min: 1, max: 80 }),
    maxWeeklyHours: body.maxWeeklyHours === undefined ? null : requireInt(body, 'maxWeeklyHours', { min: 1, max: 48 }),
    phone: body.phone === undefined ? null : optionalString(body, 'phone', { max: 20 }),
    isActive: body.isActive === undefined ? true : requireBoolean(body, 'isActive'),
  };
  res.status(201).json(await hodFacultyService.createFaculty(data, actorMeta(req)));
});

const updateFaculty = asyncHandler(async (req, res) => {
  const facultyId = parseId(req.params.id);
  const body = ensureObject(req.body);
  const data = {};

  if (body.name !== undefined) data.name = requireString(body, 'name', { min: 2, max: 120 });
  if (body.email !== undefined) data.email = requireEmail(body, 'email');
  if (body.shortCode !== undefined) {
    data.shortCode = requireString(body, 'shortCode', { max: 16, upper: true });
  }
  if (body.designation !== undefined) data.designation = requireString(body, 'designation', { min: 1, max: 80 });
  if (body.maxWeeklyHours !== undefined) {
    data.maxWeeklyHours = requireInt(body, 'maxWeeklyHours', { min: 1, max: 48 });
  }
  if (body.phone !== undefined) data.phone = optionalString(body, 'phone', { max: 20 });
  if (body.isActive !== undefined) data.isActive = requireBoolean(body, 'isActive');
  if (body.password) data.password = requireString(body, 'password', { min: 6, max: 128 });

  res.json(await hodFacultyService.updateFaculty(facultyId, data, actorMeta(req)));
});

module.exports = {
  createFaculty,
  listFaculty,
  updateFaculty,
};
