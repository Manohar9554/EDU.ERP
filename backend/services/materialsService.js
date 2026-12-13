const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { MATERIALS_UPLOAD_DIR } = require('../middleware/uploadMaterial');
const { recordAudit } = require('../utils/audit');
const { matchesBatch, normalizeBatch, sqlParamBatchMatches } = require('../utils/batchScope');
const { notifyMaterialUploaded } = require('./notificationService');

const VALID_TYPES = new Set(['NOTES', 'LAB', 'SYLLABUS', 'PAPER', 'ASSIGNMENT', 'REFERENCE']);

function sanitizeUnitFolder(value) {
  const clean = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  return clean || 'General';
}

function sanitizeDisplayFileName(originalName) {
  const base = path.basename(String(originalName || 'material')).replace(/[\r\n"]/g, '_');
  return base.slice(0, 250) || 'material';
}

function safeDeleteStoredFile(storedName) {
  if (!storedName) return;
  const target = path.resolve(MATERIALS_UPLOAD_DIR, path.basename(String(storedName)));
  if (!target.startsWith(path.resolve(MATERIALS_UPLOAD_DIR))) return;
  fs.unlink(target, () => {});
}

function formatMaterialRow(row, currentSemester = null) {
  const sem = Number(row.semester);
  return {
    id: row.id,
    departmentId: row.department_id,
    academicYearId: row.academic_year_id,
    academicYearLabel: row.academic_year_label || null,
    programId: row.program_id,
    programCode: row.program_code,
    programName: row.program_name,
    semester: sem,
    subjectId: row.subject_id,
    subjectCode: row.subject_code,
    subjectName: row.subject_name,
    unitFolder: row.unit_folder,
    title: row.title,
    description: row.description || '',
    materialType: row.material_type,
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSizeBytes: Number(row.file_size_bytes || 0),
    uploadedBy: row.uploaded_by,
    uploadedByName: row.uploaded_by_name || null,
    isCurrentSemester: currentSemester !== null ? sem === Number(currentSemester) : null,
    isPreviousSemester: currentSemester !== null ? sem < Number(currentSemester) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeActorOptions(ipOrOpts = null) {
  if (ipOrOpts && typeof ipOrOpts === 'object') {
    const actorRole = String(ipOrOpts.actorRole || 'FACULTY').toUpperCase();
    return {
      ipAddress: ipOrOpts.ipAddress || null,
      actorRole,
      isHod: actorRole === 'HOD',
    };
  }
  return {
    ipAddress: ipOrOpts || null,
    actorRole: 'FACULTY',
    isHod: false,
  };
}

async function recordMaterialDeniedAudit({
  actorUserId,
  actorRole = 'FACULTY',
  entityId = null,
  details = {},
  ipAddress = null,
}) {
  try {
    await recordAudit(db, {
      actorUserId,
      actorRole,
      action: 'MATERIAL_UPLOAD_DENIED',
      entityType: 'study_material',
      entityId,
      details,
      ipAddress,
    });
  } catch {
    // Never mask the authorization error if denied-attempt logging fails transiently.
  }
}

async function resolveDepartmentForActor(actorUserId, isHod = false) {
  if (isHod) {
    const hodRes = await db.query(
      `SELECT id FROM departments WHERE hod_user_id = $1 ORDER BY id LIMIT 1`,
      [actorUserId]
    );
    if (hodRes.rowCount > 0) return hodRes.rows[0].id;
  }

  const res = await db.query(
    `SELECT department_id FROM faculty_profiles WHERE user_id = $1`,
    [actorUserId]
  );
  if (res.rowCount === 0) {
    throw new AppError(403, 'FACULTY_PROFILE_MISSING', 'No department profile is linked to this account.');
  }
  return res.rows[0].department_id;
}

/**
 * Authorizes a faculty member against active class_allocations for the subject in
 * the active academic year and active term.
 */
async function assertFacultyAssignedToSubject(facultyUserId, subjectId, client = db) {
  const sid = Number(subjectId);
  if (!Number.isInteger(sid) || sid <= 0) {
    throw new AppError(403, 'SUBJECT_NOT_ASSIGNED', 'This subject is not assigned to you.');
  }

  const res = await client.query(
    `SELECT ca.id
     FROM class_allocations ca
     JOIN academic_terms t ON t.id = ca.term_id
     JOIN academic_years ay ON ay.id = COALESCE(ca.academic_year_id, t.academic_year_id)
     WHERE ca.faculty_id = $1
       AND ca.subject_id = $2
       AND ca.is_active = TRUE
       AND ay.is_active = TRUE
       AND t.is_active = TRUE
     LIMIT 1`,
    [facultyUserId, sid]
  );

  if (res.rowCount === 0) {
    throw new AppError(403, 'SUBJECT_NOT_ASSIGNED', 'This subject is not assigned to you.');
  }
  return res.rows[0];
}

async function resolveStudentProfile(studentUserId) {
  const res = await db.query(
    `SELECT sp.id, sp.program_id, sp.semester, sp.admission_batch,
            p.department_id, p.code AS program_code, p.name AS program_name
     FROM student_profiles sp
     JOIN programs p ON p.id = sp.program_id
     WHERE sp.user_id = $1`,
    [studentUserId]
  );
  if (res.rowCount === 0) {
    throw new AppError(404, 'STUDENT_PROFILE_NOT_FOUND', 'Student profile not found.');
  }
  return res.rows[0];
}

function buildFilterClause(params, filters, baseClauses) {
  const where = [...baseClauses];

  if (filters.academicYearId) {
    params.push(Number(filters.academicYearId));
    where.push(`sm.academic_year_id = $${params.length}`);
  }
  if (filters.semester) {
    params.push(Number(filters.semester));
    where.push(`sm.semester = $${params.length}`);
  }
  if (filters.subjectId) {
    params.push(Number(filters.subjectId));
    where.push(`sm.subject_id = $${params.length}`);
  }
  if (filters.unitFolder && filters.unitFolder.trim()) {
    params.push(filters.unitFolder.trim());
    where.push(`sm.unit_folder = $${params.length}`);
  }
  if (filters.materialType && VALID_TYPES.has(String(filters.materialType).toUpperCase())) {
    params.push(String(filters.materialType).toUpperCase());
    where.push(`sm.material_type = $${params.length}`);
  }
  if (filters.query && filters.query.trim()) {
    params.push(`%${filters.query.trim()}%`);
    where.push(
      `(sm.title ILIKE $${params.length} OR sm.description ILIKE $${params.length} OR sm.unit_folder ILIKE $${params.length} OR s.code ILIKE $${params.length} OR s.name ILIKE $${params.length} OR sm.file_name ILIKE $${params.length})`
    );
  }
  return where;
}

async function getFacultyMaterialsWorkspace(actorUserId, filters = {}, ipOrOpts = null) {
  const { isHod } = normalizeActorOptions(ipOrOpts);
  const departmentId = await resolveDepartmentForActor(actorUserId, isHod);
  const params = [departmentId];
  const where = buildFilterClause(params, filters, ['sm.department_id = $1']);

  const subjectsQuery = isHod
    ? db.query(
        `SELECT s.id, s.code, s.name, s.semester, s.program_id, s.admission_batch, p.code AS program_code
         FROM subjects s
         JOIN programs p ON p.id = s.program_id
         WHERE s.department_id = $1
         ORDER BY s.semester ASC, s.code ASC`,
        [departmentId]
      )
    : db.query(
        `SELECT DISTINCT s.id, s.code, s.name, s.semester, s.program_id, s.admission_batch, p.code AS program_code
         FROM subjects s
         JOIN programs p ON p.id = s.program_id
         JOIN class_allocations ca ON ca.subject_id = s.id
         JOIN academic_terms t ON t.id = ca.term_id
         JOIN academic_years ay ON ay.id = COALESCE(ca.academic_year_id, t.academic_year_id)
         WHERE s.department_id = $1
           AND ca.faculty_id = $2
           AND ca.is_active = TRUE
           AND ay.is_active = TRUE
           AND t.is_active = TRUE
         ORDER BY s.semester ASC, s.code ASC`,
        [departmentId, actorUserId]
      );

  const [materialsRes, yearsRes, subjectsRes, foldersRes] = await Promise.all([
    db.query(
      `SELECT sm.*,
              ay.label AS academic_year_label,
              p.code AS program_code, p.name AS program_name,
              s.code AS subject_code, s.name AS subject_name,
              u.name AS uploaded_by_name
       FROM study_materials sm
       JOIN programs p ON p.id = sm.program_id
       JOIN subjects s ON s.id = sm.subject_id
       JOIN users u ON u.id = sm.uploaded_by
       LEFT JOIN academic_years ay ON ay.id = sm.academic_year_id
       WHERE ${where.join(' AND ')}
       ORDER BY sm.semester DESC, s.code ASC, sm.unit_folder ASC, sm.updated_at DESC`,
      params
    ),
    db.query(
      `SELECT id, label, is_active FROM academic_years ORDER BY starts_on DESC NULLS LAST, id DESC`
    ),
    subjectsQuery,
    db.query(
      `SELECT DISTINCT unit_folder FROM study_materials WHERE department_id = $1 ORDER BY unit_folder ASC`,
      [departmentId]
    ),
  ]);

  const assignedSubjectIds = new Set(subjectsRes.rows.map((s) => Number(s.id)));

  return {
    meta: {
      academicYears: yearsRes.rows.map((y) => ({
        id: y.id,
        label: y.label,
        isActive: Boolean(y.is_active),
      })),
      subjects: subjectsRes.rows.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        semester: Number(s.semester),
        programId: s.program_id,
        programCode: s.program_code,
        admissionBatch: s.admission_batch || null,
      })),
      folders: foldersRes.rows.map((f) => f.unit_folder),
    },
    materials: materialsRes.rows.map((row) => ({
      ...formatMaterialRow(row),
      canEdit:
        isHod ||
        (Number(row.uploaded_by) === Number(actorUserId) &&
          assignedSubjectIds.has(Number(row.subject_id))),
    })),
  };
}

async function createMaterial(actorUserId, body, file, ipOrOpts = null) {
  if (!file) {
    throw new AppError(400, 'FILE_REQUIRED', 'Please choose a study material file to upload.');
  }

  const { ipAddress, actorRole, isHod } = normalizeActorOptions(ipOrOpts);
  const departmentId = await resolveDepartmentForActor(actorUserId, isHod);
  const subjectId = Number(body.subjectId);
  const academicYearId = body.academicYearId ? Number(body.academicYearId) : null;
  const title = String(body.title || '').trim().slice(0, 180);
  const description = String(body.description || '').trim().slice(0, 1500);
  const unitFolder = sanitizeUnitFolder(body.unitFolder);
  const materialType = String(body.materialType || 'NOTES').toUpperCase();

  if (!Number.isInteger(subjectId) || subjectId <= 0) {
    safeDeleteStoredFile(file.filename);
    throw new AppError(400, 'VALIDATION_ERROR', 'Subject is required.');
  }
  if (!title) {
    safeDeleteStoredFile(file.filename);
    throw new AppError(400, 'VALIDATION_ERROR', 'Material title is required.');
  }
  if (!VALID_TYPES.has(materialType)) {
    safeDeleteStoredFile(file.filename);
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid material type.');
  }

  try {
    const createdId = await db.withTransaction(async (client) => {
      if (!isHod) {
        await assertFacultyAssignedToSubject(actorUserId, subjectId, client);
      }

      const subjRes = await client.query(
        `SELECT id, program_id, semester, department_id FROM subjects WHERE id = $1`,
        [subjectId]
      );
      if (subjRes.rowCount === 0) {
        if (!isHod) {
          throw new AppError(403, 'SUBJECT_NOT_ASSIGNED', 'This subject is not assigned to you.');
        }
        throw new AppError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
      }
      const subj = subjRes.rows[0];
      if (Number(subj.department_id) !== Number(departmentId)) {
        if (!isHod) {
          throw new AppError(403, 'SUBJECT_NOT_ASSIGNED', 'This subject is not assigned to you.');
        }
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to upload study materials to another department.');
      }

      const displayFile = sanitizeDisplayFileName(file.originalname);
      const insRes = await client.query(
        `INSERT INTO study_materials
           (department_id, academic_year_id, program_id, semester, subject_id, unit_folder,
            title, description, material_type, file_name, stored_name, mime_type, file_size_bytes, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id`,
        [
          departmentId,
          academicYearId,
          subj.program_id,
          subj.semester,
          subj.id,
          unitFolder,
          title,
          description,
          materialType,
          displayFile,
          file.filename,
          file.mimetype || 'application/octet-stream',
          Number(file.size || 0),
          actorUserId,
        ]
      );

      const materialId = insRes.rows[0].id;
      await notifyMaterialUploaded(client, {
        actorUserId,
        departmentId,
        programId: subj.program_id,
        semester: subj.semester,
        subjectId: subj.id,
        materialId,
        title,
        unitFolder,
        materialType,
        fileName: displayFile,
      });
      await recordAudit(client, {
        actorUserId,
        actorRole,
        action: 'MATERIAL_UPLOADED',
        entityType: 'study_material',
        entityId: materialId,
        details: { departmentId, subjectId: subj.id, semester: subj.semester, unitFolder, title, fileName: displayFile },
        ipAddress,
      });
      return materialId;
    });

    const rowRes = await db.query(
      `SELECT sm.*, ay.label AS academic_year_label, p.code AS program_code, p.name AS program_name,
              s.code AS subject_code, s.name AS subject_name, u.name AS uploaded_by_name
       FROM study_materials sm
       JOIN programs p ON p.id = sm.program_id
       JOIN subjects s ON s.id = sm.subject_id
       JOIN users u ON u.id = sm.uploaded_by
       LEFT JOIN academic_years ay ON ay.id = sm.academic_year_id
       WHERE sm.id = $1`,
      [createdId]
    );
    return { material: { ...formatMaterialRow(rowRes.rows[0]), canEdit: true } };
  } catch (err) {
    safeDeleteStoredFile(file.filename);
    if (err instanceof AppError && err.status === 403) {
      await recordMaterialDeniedAudit({
        actorUserId,
        actorRole,
        entityId: null,
        details: {
          operation: 'CREATE',
          departmentId,
          subjectId,
          unitFolder,
          title,
          reason: err.code,
          message: err.message,
        },
        ipAddress,
      });
    }
    throw err;
  }
}

async function updateMaterial(actorUserId, materialId, body, newFile = null, ipOrOpts = null) {
  const { ipAddress, actorRole, isHod } = normalizeActorOptions(ipOrOpts);
  const departmentId = await resolveDepartmentForActor(actorUserId, isHod);
  let oldStoredToDelete = null;
  let existingSubjectId = null;
  let targetSubjectId = body.subjectId ? Number(body.subjectId) : null;

  try {
    await db.withTransaction(async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM study_materials WHERE id = $1 FOR UPDATE`,
        [materialId]
      );
      if (existingRes.rowCount === 0) {
        throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Study material not found.');
      }
      const existing = existingRes.rows[0];
      existingSubjectId = existing.subject_id;
      if (Number(existing.department_id) !== Number(departmentId)) {
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to update study materials from another department.');
      }
      const subjectId = body.subjectId ? Number(body.subjectId) : existing.subject_id;
      targetSubjectId = subjectId;

      if (!isHod) {
        if (Number(existing.uploaded_by) !== Number(actorUserId)) {
          throw new AppError(403, 'FORBIDDEN', 'You can only update study materials that you uploaded.');
        }
        await assertFacultyAssignedToSubject(actorUserId, existing.subject_id, client);
        if (subjectId !== Number(existing.subject_id)) {
          await assertFacultyAssignedToSubject(actorUserId, subjectId, client);
        }
      }

      const academicYearId =
        body.academicYearId !== undefined
          ? body.academicYearId
            ? Number(body.academicYearId)
            : null
          : existing.academic_year_id;
      const title =
        body.title !== undefined ? String(body.title).trim().slice(0, 180) : existing.title;
      const description =
        body.description !== undefined ? String(body.description).trim().slice(0, 1500) : existing.description;
      const unitFolder =
        body.unitFolder !== undefined ? sanitizeUnitFolder(body.unitFolder) : existing.unit_folder;
      const materialType =
        body.materialType !== undefined ? String(body.materialType).toUpperCase() : existing.material_type;

      if (!title) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Material title cannot be empty.');
      }
      if (!VALID_TYPES.has(materialType)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid material type.');
      }

      const subjRes = await client.query(
        `SELECT id, program_id, semester, department_id FROM subjects WHERE id = $1`,
        [subjectId]
      );
      if (subjRes.rowCount === 0) {
        if (!isHod) {
          throw new AppError(403, 'SUBJECT_NOT_ASSIGNED', 'This subject is not assigned to you.');
        }
        throw new AppError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
      }
      if (Number(subjRes.rows[0].department_id) !== Number(departmentId)) {
        if (!isHod) {
          throw new AppError(403, 'SUBJECT_NOT_ASSIGNED', 'This subject is not assigned to you.');
        }
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to move study materials to another department.');
      }
      const subj = subjRes.rows[0];

      const nextFileName = newFile ? sanitizeDisplayFileName(newFile.originalname) : existing.file_name;
      const nextStoredName = newFile ? newFile.filename : existing.stored_name;
      const nextMimeType = newFile ? newFile.mimetype || 'application/octet-stream' : existing.mime_type;
      const nextSize = newFile ? Number(newFile.size || 0) : existing.file_size_bytes;

      if (newFile && existing.stored_name !== nextStoredName) {
        oldStoredToDelete = existing.stored_name;
      }

      await client.query(
        `UPDATE study_materials
         SET academic_year_id = $2,
             program_id = $3,
             semester = $4,
             subject_id = $5,
             unit_folder = $6,
             title = $7,
             description = $8,
             material_type = $9,
             file_name = $10,
             stored_name = $11,
             mime_type = $12,
             file_size_bytes = $13,
             updated_at = NOW()
         WHERE id = $1`,
        [
          materialId,
          academicYearId,
          subj.program_id,
          subj.semester,
          subj.id,
          unitFolder,
          title,
          description,
          materialType,
          nextFileName,
          nextStoredName,
          nextMimeType,
          nextSize,
        ]
      );

      await recordAudit(client, {
        actorUserId,
        actorRole,
        action: 'MATERIAL_UPDATED',
        entityType: 'study_material',
        entityId: materialId,
        details: { departmentId, subjectId: subj.id, semester: subj.semester, unitFolder, title, replacedFile: Boolean(newFile) },
        ipAddress,
      });
    });

    if (oldStoredToDelete) {
      safeDeleteStoredFile(oldStoredToDelete);
    }

    const rowRes = await db.query(
      `SELECT sm.*, ay.label AS academic_year_label, p.code AS program_code, p.name AS program_name,
              s.code AS subject_code, s.name AS subject_name, u.name AS uploaded_by_name
       FROM study_materials sm
       JOIN programs p ON p.id = sm.program_id
       JOIN subjects s ON s.id = sm.subject_id
       JOIN users u ON u.id = sm.uploaded_by
       LEFT JOIN academic_years ay ON ay.id = sm.academic_year_id
       WHERE sm.id = $1`,
      [materialId]
    );
    return { material: { ...formatMaterialRow(rowRes.rows[0]), canEdit: true } };
  } catch (err) {
    if (newFile) safeDeleteStoredFile(newFile.filename);
    if (err instanceof AppError && err.status === 403) {
      await recordMaterialDeniedAudit({
        actorUserId,
        actorRole,
        entityId: materialId,
        details: {
          operation: 'UPDATE',
          departmentId,
          materialId,
          existingSubjectId,
          targetSubjectId,
          reason: err.code,
          message: err.message,
        },
        ipAddress,
      });
    }
    throw err;
  }
}

async function deleteMaterial(actorUserId, materialId, ipOrOpts = null) {
  const { ipAddress, actorRole, isHod } = normalizeActorOptions(ipOrOpts);
  const departmentId = await resolveDepartmentForActor(actorUserId, isHod);
  let deletedStoredName = null;
  let existingSubjectId = null;

  try {
    await db.withTransaction(async (client) => {
      const existingRes = await client.query(
        `SELECT id, department_id, uploaded_by, subject_id, title, stored_name FROM study_materials WHERE id = $1 FOR UPDATE`,
        [materialId]
      );
      if (existingRes.rowCount === 0) {
        throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Study material not found.');
      }
      const existing = existingRes.rows[0];
      existingSubjectId = existing.subject_id;
      if (Number(existing.department_id) !== Number(departmentId)) {
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to delete study materials from another department.');
      }

      if (!isHod) {
        if (Number(existing.uploaded_by) !== Number(actorUserId)) {
          throw new AppError(403, 'FORBIDDEN', 'You can only delete study materials that you uploaded.');
        }
        await assertFacultyAssignedToSubject(actorUserId, existing.subject_id, client);
      }
      deletedStoredName = existing.stored_name;

      await client.query(`DELETE FROM study_materials WHERE id = $1`, [materialId]);
      await recordAudit(client, {
        actorUserId,
        actorRole,
        action: 'MATERIAL_DELETED',
        entityType: 'study_material',
        entityId: materialId,
        details: { departmentId, subjectId: existing.subject_id, title: existing.title },
        ipAddress,
      });
    });

    if (deletedStoredName) {
      safeDeleteStoredFile(deletedStoredName);
    }
    return { deletedId: materialId };
  } catch (err) {
    if (err instanceof AppError && err.status === 403) {
      await recordMaterialDeniedAudit({
        actorUserId,
        actorRole,
        entityId: materialId,
        details: {
          operation: 'DELETE',
          departmentId,
          materialId,
          subjectId: existingSubjectId,
          reason: err.code,
          message: err.message,
        },
        ipAddress,
      });
    }
    throw err;
  }
}

async function getFacultyDownloadTarget(actorUserId, materialId, ipOrOpts = null) {
  const { isHod } = normalizeActorOptions(ipOrOpts);
  const departmentId = await resolveDepartmentForActor(actorUserId, isHod);
  const res = await db.query(
    `SELECT id, department_id, file_name, stored_name, mime_type FROM study_materials WHERE id = $1`,
    [materialId]
  );
  if (res.rowCount === 0) {
    throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Study material not found.');
  }
  const row = res.rows[0];
  if (Number(row.department_id) !== Number(departmentId)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to download study materials from another department.');
  }
  const filePath = path.resolve(MATERIALS_UPLOAD_DIR, path.basename(row.stored_name));
  if (!fs.existsSync(filePath)) {
    throw new AppError(404, 'FILE_MISSING', 'Uploaded file is missing from server storage.');
  }
  return { filePath, fileName: row.file_name, mimeType: row.mime_type };
}

async function getStudentMaterialsWorkspace(studentUserId, filters = {}) {
  const profile = await resolveStudentProfile(studentUserId);
  const studentBatch = normalizeBatch(profile.admission_batch);
  const params = [profile.program_id, profile.semester, studentBatch];
  const baseClauses = [
    'sm.program_id = $1',
    'sm.semester <= $2',
    sqlParamBatchMatches(3, 's.admission_batch'),
  ];

  if (filters.scope === 'current') {
    baseClauses.push('sm.semester = $2');
  } else if (filters.scope === 'previous') {
    baseClauses.push('sm.semester < $2');
  }

  const where = buildFilterClause(params, filters, baseClauses);

  const [materialsRes, yearsRes, subjectsRes, foldersRes, countsRes] = await Promise.all([
    db.query(
      `SELECT sm.*,
              ay.label AS academic_year_label,
              p.code AS program_code, p.name AS program_name,
              s.code AS subject_code, s.name AS subject_name,
              u.name AS uploaded_by_name
       FROM study_materials sm
       JOIN programs p ON p.id = sm.program_id
       JOIN subjects s ON s.id = sm.subject_id
       JOIN users u ON u.id = sm.uploaded_by
       LEFT JOIN academic_years ay ON ay.id = sm.academic_year_id
       WHERE ${where.join(' AND ')}
       ORDER BY (sm.semester = $2) DESC, sm.semester DESC, s.code ASC, sm.unit_folder ASC, sm.updated_at DESC`,
      params
    ),
    db.query(
      `SELECT DISTINCT ay.id, ay.label, ay.starts_on
       FROM study_materials sm
       JOIN subjects s ON s.id = sm.subject_id
       JOIN academic_years ay ON ay.id = sm.academic_year_id
       WHERE sm.program_id = $1 AND sm.semester <= $2 AND ${sqlParamBatchMatches(3, 's.admission_batch')}
       ORDER BY ay.starts_on DESC NULLS LAST, ay.id DESC`,
      [profile.program_id, profile.semester, studentBatch]
    ),
    db.query(
      `SELECT id, code, name, semester, admission_batch
       FROM subjects s
       WHERE s.program_id = $1 AND s.semester <= $2 AND ${sqlParamBatchMatches(3, 's.admission_batch')}
       ORDER BY s.semester DESC, s.code ASC`,
      [profile.program_id, profile.semester, studentBatch]
    ),
    db.query(
      `SELECT DISTINCT sm.unit_folder
       FROM study_materials sm
       JOIN subjects s ON s.id = sm.subject_id
       WHERE sm.program_id = $1 AND sm.semester <= $2 AND ${sqlParamBatchMatches(3, 's.admission_batch')}
       ORDER BY sm.unit_folder ASC`,
      [profile.program_id, profile.semester, studentBatch]
    ),
    db.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE sm.semester = $2)::int AS current_sem_count,
         COUNT(*) FILTER (WHERE sm.semester < $2)::int AS prev_sem_count
       FROM study_materials sm
       JOIN subjects s ON s.id = sm.subject_id
       WHERE sm.program_id = $1 AND sm.semester <= $2 AND ${sqlParamBatchMatches(3, 's.admission_batch')}`,
      [profile.program_id, profile.semester, studentBatch]
    ),
  ]);

  const counts = countsRes.rows[0] || { total: 0, current_sem_count: 0, prev_sem_count: 0 };
  const availableSemesters = Array.from({ length: Number(profile.semester) }, (_, idx) => Number(profile.semester) - idx);

  return {
    student: {
      programCode: profile.program_code,
      programName: profile.program_name,
      currentSemester: Number(profile.semester),
      admissionBatch: studentBatch,
    },
    counts: {
      total: Number(counts.total || 0),
      currentSemesterCount: Number(counts.current_sem_count || 0),
      previousSemestersCount: Number(counts.prev_sem_count || 0),
    },
    filters: {
      academicYears: yearsRes.rows.map((y) => ({ id: y.id, label: y.label })),
      semesters: availableSemesters,
      subjects: subjectsRes.rows.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        semester: Number(s.semester),
      })),
      folders: foldersRes.rows.map((f) => f.unit_folder),
    },
    materials: materialsRes.rows.map((row) => formatMaterialRow(row, profile.semester)),
  };
}

async function getStudentDownloadTarget(studentUserId, materialId) {
  const profile = await resolveStudentProfile(studentUserId);
  const res = await db.query(
    `SELECT sm.id, sm.program_id, sm.semester, sm.file_name, sm.stored_name, sm.mime_type,
            s.admission_batch AS subject_admission_batch
     FROM study_materials sm
     JOIN subjects s ON s.id = sm.subject_id
     WHERE sm.id = $1`,
    [materialId]
  );
  if (res.rowCount === 0) {
    throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Study material not found.');
  }
  const row = res.rows[0];
  if (
    Number(row.program_id) !== Number(profile.program_id) ||
    Number(row.semester) > Number(profile.semester) ||
    !matchesBatch(profile.admission_batch, row.subject_admission_batch)
  ) {
    throw new AppError(403, 'FORBIDDEN', 'You only have access to materials for your program up to your current semester.');
  }
  const filePath = path.resolve(MATERIALS_UPLOAD_DIR, path.basename(row.stored_name));
  if (!fs.existsSync(filePath)) {
    throw new AppError(404, 'FILE_MISSING', 'Material file is unavailable on server storage.');
  }
  return { filePath, fileName: row.file_name, mimeType: row.mime_type };
}

module.exports = {
  VALID_TYPES,
  sanitizeUnitFolder,
  sanitizeDisplayFileName,
  formatMaterialRow,
  assertFacultyAssignedToSubject,
  getFacultyMaterialsWorkspace,
  createMaterial,
  updateMaterial,
  deleteMaterial,
  getFacultyDownloadTarget,
  getStudentMaterialsWorkspace,
  getStudentDownloadTarget,
};
