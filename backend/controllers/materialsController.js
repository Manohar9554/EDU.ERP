const { AppError, asyncHandler } = require('../middleware/errorHandler');
const materialsService = require('../services/materialsService');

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

function extractFilters(query) {
  return {
    academicYearId: query.academicYearId ? parseId(query.academicYearId, 'academicYearId') : null,
    semester: query.semester ? parseId(query.semester, 'semester') : null,
    subjectId: query.subjectId ? parseId(query.subjectId, 'subjectId') : null,
    unitFolder: typeof query.unitFolder === 'string' ? query.unitFolder : '',
    materialType: typeof query.materialType === 'string' ? query.materialType : '',
    scope: typeof query.scope === 'string' ? query.scope : 'all',
    query: typeof query.q === 'string' ? query.q : '',
  };
}

function actorOptions(req) {
  return {
    ipAddress: ipOf(req),
    actorRole: req.user?.role || 'FACULTY',
  };
}

const listFacultyMaterials = asyncHandler(async (req, res) => {
  res.json(
    await materialsService.getFacultyMaterialsWorkspace(req.user.id, extractFilters(req.query), actorOptions(req))
  );
});

const uploadFacultyMaterial = asyncHandler(async (req, res) => {
  const result = await materialsService.createMaterial(
    req.user.id,
    req.body || {},
    req.file || null,
    actorOptions(req)
  );
  res.status(201).json(result);
});

const updateFacultyMaterial = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'materialId');
  res.json(
    await materialsService.updateMaterial(
      req.user.id,
      id,
      req.body || {},
      req.file || null,
      actorOptions(req)
    )
  );
});

const deleteFacultyMaterial = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'materialId');
  res.json(await materialsService.deleteMaterial(req.user.id, id, actorOptions(req)));
});

const downloadFacultyMaterial = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'materialId');
  const { filePath, fileName } = await materialsService.getFacultyDownloadTarget(
    req.user.id,
    id,
    actorOptions(req)
  );
  res.download(filePath, fileName);
});

const listStudentMaterials = asyncHandler(async (req, res) => {
  res.json(await materialsService.getStudentMaterialsWorkspace(req.user.id, extractFilters(req.query)));
});

const downloadStudentMaterial = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'materialId');
  const { filePath, fileName } = await materialsService.getStudentDownloadTarget(req.user.id, id);
  res.download(filePath, fileName);
});

module.exports = {
  listFacultyMaterials,
  uploadFacultyMaterial,
  updateFacultyMaterial,
  deleteFacultyMaterial,
  downloadFacultyMaterial,
  listStudentMaterials,
  downloadStudentMaterial,
};
