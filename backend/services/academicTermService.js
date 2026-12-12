const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const {
  normalizeTermType,
  semestersForTerm,
  termDisplayName,
  termTypeFromSemester,
} = require('../utils/academicTerm');

const TERM_SELECT = `
  SELECT
    t.id,
    t.academic_year_id AS "academicYearId",
    ay.label AS "academicYearLabel",
    t.term_type AS "termType",
    t.starts_on AS "startsOn",
    t.ends_on AS "endsOn",
    t.is_active AS "isActive"
  FROM academic_terms t
  JOIN academic_years ay ON ay.id = t.academic_year_id
`;

function formatTerm(row) {
  if (!row) return null;
  const termType = row.termType || row.term_type;
  const academicYearId = row.academicYearId ?? row.academic_year_id;
  const academicYearLabel = row.academicYearLabel ?? row.academic_year_label ?? null;
  const isActive = row.isActive ?? row.is_active ?? false;
  return {
    id: row.id,
    academicYearId,
    academicYearLabel,
    termType,
    termLabel: `${termDisplayName(termType)} term`,
    semesters: semestersForTerm(termType),
    startsOn: row.startsOn ?? row.starts_on ?? null,
    endsOn: row.endsOn ?? row.ends_on ?? null,
    isActive,
  };
}

function parseStartYear(label) {
  const match = /^(\d{4})/.exec(String(label || ''));
  return match ? Number(match[1]) : null;
}

function deriveTermDates(year) {
  const startYear = parseStartYear(year.label);
  if (!startYear) {
    return {
      oddStartsOn: year.starts_on || null,
      oddEndsOn: year.ends_on || null,
      evenStartsOn: year.starts_on || null,
      evenEndsOn: year.ends_on || null,
    };
  }
  return {
    oddStartsOn: `${startYear}-07-01`,
    oddEndsOn: `${startYear}-12-31`,
    evenStartsOn: `${startYear + 1}-01-01`,
    evenEndsOn: `${startYear + 1}-06-30`,
  };
}

async function ensureTermsForYear(client, academicYearId) {
  const yearRes = await client.query(
    'SELECT id, label, starts_on, ends_on FROM academic_years WHERE id = $1',
    [academicYearId]
  );
  const year = yearRes.rows[0];
  if (!year) return;

  const dates = deriveTermDates(year);
  await client.query(
    `INSERT INTO academic_terms (academic_year_id, term_type, starts_on, ends_on)
     VALUES ($1, 'ODD', $2, $3), ($1, 'EVEN', $4, $5)
     ON CONFLICT (academic_year_id, term_type) DO NOTHING`,
    [year.id, dates.oddStartsOn, dates.oddEndsOn, dates.evenStartsOn, dates.evenEndsOn]
  );
}

async function listTerms(runner = db) {
  const res = await runner.query(
    `${TERM_SELECT} ORDER BY ay.label DESC,
       CASE t.term_type WHEN 'ODD' THEN 0 ELSE 1 END`
  );
  return res.rows.map(formatTerm);
}

async function getActiveTerm(runner = db) {
  const res = await runner.query(`${TERM_SELECT} WHERE t.is_active = TRUE LIMIT 1`);
  return formatTerm(res.rows[0]);
}

/**
 * Resolves a term by parity, preferring the active term's academic year.
 * When an explicit academic year is given, its term pair is created if missing.
 */
async function resolveTermRow(client, { academicYearId = null, termType = null } = {}) {
  if (termType === null || termType === undefined) {
    const active = await getActiveTerm(client);
    if (active) return active;

    const fallback = await client.query(
      `${TERM_SELECT} ORDER BY (ay.is_active) DESC, ay.label DESC,
         CASE t.term_type WHEN 'ODD' THEN 0 ELSE 1 END LIMIT 1`
    );
    if (fallback.rows[0]) return formatTerm(fallback.rows[0]);

    const yearRes = await client.query(
      'SELECT id FROM academic_years ORDER BY is_active DESC, label DESC LIMIT 1'
    );
    if (!yearRes.rows[0]) return null;
    await ensureTermsForYear(client, yearRes.rows[0].id);
    const created = await client.query(
      `${TERM_SELECT} ORDER BY (ay.is_active) DESC, ay.label DESC,
         CASE t.term_type WHEN 'ODD' THEN 0 ELSE 1 END LIMIT 1`
    );
    return formatTerm(created.rows[0]);
  }

  const type = normalizeTermType(termType);

  if (academicYearId) {
    await ensureTermsForYear(client, academicYearId);
    const res = await client.query(
      `${TERM_SELECT} WHERE t.academic_year_id = $1 AND t.term_type = $2 LIMIT 1`,
      [academicYearId, type]
    );
    return formatTerm(res.rows[0]);
  }

  const res = await client.query(
    `${TERM_SELECT}
     WHERE t.term_type = $1
     ORDER BY (t.is_active) DESC, (ay.is_active) DESC, ay.label DESC
     LIMIT 1`,
    [type]
  );
  if (res.rows[0]) return formatTerm(res.rows[0]);

  const yearRes = await client.query(
    'SELECT id FROM academic_years ORDER BY is_active DESC, label DESC LIMIT 1'
  );
  if (!yearRes.rows[0]) return null;
  await ensureTermsForYear(client, yearRes.rows[0].id);
  const created = await client.query(
    `${TERM_SELECT} WHERE t.academic_year_id = $1 AND t.term_type = $2 LIMIT 1`,
    [yearRes.rows[0].id, type]
  );
  return formatTerm(created.rows[0]);
}

async function resolveTermForSemester(client, { semester, academicYearId = null }) {
  const termType = termTypeFromSemester(semester);
  return resolveTermRow(client, { academicYearId, termType });
}

async function activateTerm(termId, actor) {
  return db.withTransaction(async (client) => {
    const targetRes = await client.query(`${TERM_SELECT} WHERE t.id = $1 LIMIT 1`, [termId]);
    const target = formatTerm(targetRes.rows[0]);
    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'Academic term not found.');
    }

    const previous = await getActiveTerm(client);
    await client.query(
      'UPDATE academic_terms SET is_active = FALSE, updated_at = NOW() WHERE is_active = TRUE AND id <> $1',
      [termId]
    );
    await client.query(
      'UPDATE academic_terms SET is_active = TRUE, updated_at = NOW() WHERE id = $1',
      [termId]
    );

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'TERM_ACTIVATED',
      entityType: 'academic_terms',
      entityId: termId,
      details: {
        academicYearId: target.academicYearId,
        academicYearLabel: target.academicYearLabel,
        termType: target.termType,
        previousTermId: previous?.id || null,
        previousTermType: previous?.termType || null,
        previousAcademicYearId: previous?.academicYearId || null,
      },
      ipAddress: actor.ipAddress,
    });

    return { ...target, isActive: true };
  });
}

module.exports = {
  activateTerm,
  ensureTermsForYear,
  formatTerm,
  getActiveTerm,
  listTerms,
  resolveTermForSemester,
  resolveTermRow,
};
