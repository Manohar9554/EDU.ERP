const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');

const DEFAULT_MAX_WEEKLY_HOURS = 18;

function serializeRule(row) {
  if (!row) {
    return {
      id: null,
      departmentId: null,
      departmentCode: null,
      departmentName: null,
      defaultMaxWeeklyHours: DEFAULT_MAX_WEEKLY_HOURS,
      enforceHardCap: true,
      updatedAt: null,
    };
  }
  return {
    id: row.id,
    departmentId: row.department_id ?? null,
    departmentCode: row.department_code || null,
    departmentName: row.department_name || null,
    defaultMaxWeeklyHours: Number(row.default_max_weekly_hours || DEFAULT_MAX_WEEKLY_HOURS),
    enforceHardCap: row.enforce_hard_cap !== false,
    updatedAt: row.updated_at || null,
  };
}

async function getEffectiveWorkloadRule(client = db, departmentId = null) {
  const res = await client.query(
    `SELECT ws.id, ws.department_id, ws.default_max_weekly_hours, ws.enforce_hard_cap, ws.updated_at,
            d.code AS department_code, d.name AS department_name
     FROM workload_settings ws
     LEFT JOIN departments d ON d.id = ws.department_id
     WHERE ($1::int IS NOT NULL AND ws.department_id = $1) OR ws.department_id IS NULL
     ORDER BY ws.department_id NULLS LAST
     LIMIT 1`,
    [departmentId || null]
  );
  return serializeRule(res.rows[0] || null);
}

async function listWorkloadSettings() {
  const res = await db.query(
    `SELECT ws.id, ws.department_id, ws.default_max_weekly_hours, ws.enforce_hard_cap, ws.updated_at,
            d.code AS department_code, d.name AS department_name
     FROM workload_settings ws
     LEFT JOIN departments d ON d.id = ws.department_id
     ORDER BY ws.department_id NULLS FIRST, d.code ASC`
  );
  const rules = res.rows.map(serializeRule);
  const globalRule = rules.find((r) => r.departmentId === null) || serializeRule(null);
  return { globalRule, rules };
}

async function upsertWorkloadSettings(
  { departmentId = null, defaultMaxWeeklyHours, enforceHardCap = true },
  actor
) {
  const maxHours = Number(defaultMaxWeeklyHours);
  if (!Number.isInteger(maxHours) || maxHours < 1 || maxHours > 48) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'defaultMaxWeeklyHours must be an integer between 1 and 48.',
      { field: 'defaultMaxWeeklyHours' }
    );
  }

  return db.withTransaction(async (client) => {
    if (departmentId !== null && departmentId !== undefined) {
      const deptCheck = await client.query('SELECT id FROM departments WHERE id = $1', [departmentId]);
      if (deptCheck.rowCount === 0) {
        throw new AppError(404, 'NOT_FOUND', 'Department not found.');
      }
    }

    let res;
    if (departmentId === null || departmentId === undefined) {
      const existing = await client.query(
        'SELECT id FROM workload_settings WHERE department_id IS NULL LIMIT 1'
      );
      if (existing.rowCount > 0) {
        res = await client.query(
          `UPDATE workload_settings
           SET default_max_weekly_hours = $1, enforce_hard_cap = $2, updated_by = $3, updated_at = NOW()
           WHERE id = $4
           RETURNING *`,
          [maxHours, Boolean(enforceHardCap), actor.id, existing.rows[0].id]
        );
      } else {
        res = await client.query(
          `INSERT INTO workload_settings (department_id, default_max_weekly_hours, enforce_hard_cap, updated_by)
           VALUES (NULL, $1, $2, $3)
           RETURNING *`,
          [maxHours, Boolean(enforceHardCap), actor.id]
        );
      }
    } else {
      res = await client.query(
        `INSERT INTO workload_settings (department_id, default_max_weekly_hours, enforce_hard_cap, updated_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (department_id) DO UPDATE
           SET default_max_weekly_hours = EXCLUDED.default_max_weekly_hours,
               enforce_hard_cap = EXCLUDED.enforce_hard_cap,
               updated_by = EXCLUDED.updated_by,
               updated_at = NOW()
         RETURNING *`,
        [departmentId, maxHours, Boolean(enforceHardCap), actor.id]
      );
    }

    const saved = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'WORKLOAD_SETTINGS_UPDATED',
      entityType: 'workload_settings',
      entityId: String(saved.id),
      details: {
        departmentId: saved.department_id,
        defaultMaxWeeklyHours: saved.default_max_weekly_hours,
        enforceHardCap: saved.enforce_hard_cap,
      },
      ipAddress: actor.ipAddress,
    });

    return serializeRule(saved);
  });
}

module.exports = {
  DEFAULT_MAX_WEEKLY_HOURS,
  getEffectiveWorkloadRule,
  listWorkloadSettings,
  upsertWorkloadSettings,
};
