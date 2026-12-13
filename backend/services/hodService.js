const db = require('../config/db');
const { sqlBatchMatches } = require('../utils/batchScope');

const DEFAULTER_THRESHOLD = 0.75;

function attendancePercent(present, total) {
  if (!total) return 0;
  return Math.round((Number(present) / Number(total)) * 1000) / 10;
}

function formatActivityRows(rows = []) {
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    actor: row.actor_name || row.actor_role || 'System',
    details: row.details || {},
    createdAt: row.created_at,
  }));
}

function buildAttentionItems({ defaulters = [], facultyWithoutAllocation = [] } = {}) {
  return [
    ...defaulters.map((item) => ({
      id: `student-${item.id}`,
      severity: 'warn',
      title: `${item.name} is below the attendance threshold`,
      detail: `${attendancePercent(item.present, item.total)}% across ${item.total} recorded sessions.`,
    })),
    ...facultyWithoutAllocation.map((item) => ({
      id: `faculty-${item.id}`,
      severity: 'info',
      title: `${item.name} has no class allocation`,
      detail: 'Assign a subject to balance department workload.',
    })),
  ];
}

async function resolveDepartment(userId) {
  const res = await db.query(
    `SELECT DISTINCT d.id, d.code, d.name
     FROM departments d
     LEFT JOIN faculty_profiles fp ON fp.department_id = d.id
     WHERE d.hod_user_id = $1 OR fp.user_id = $1
     ORDER BY d.id
     LIMIT 1`,
    [userId]
  );
  return res.rows[0] || null;
}

async function getDashboard(userId) {
  const department = await resolveDepartment(userId);
  if (!department) {
    return {
      department: null,
      stats: { students: 0, faculty: 0, subjects: 0, allocations: 0, attendance: 0, defaulters: 0 },
      attention: [],
      activity: [],
    };
  }

  const deptId = department.id;
  const [
    students,
    faculty,
    subjects,
    allocations,
    attendance,
    defaulters,
    facultyWithoutAllocation,
    activity,
  ] = await Promise.all([
    db.query(
      `SELECT COUNT(*)::int AS count
       FROM student_profiles sp
       JOIN programs p ON p.id = sp.program_id
       WHERE p.department_id = $1`,
      [deptId]
    ),
    db.query(
      `SELECT COUNT(DISTINCT u.id)::int AS count
       FROM users u
       JOIN roles r ON r.id = u.role_id
       JOIN faculty_profiles fp ON fp.user_id = u.id
       WHERE fp.department_id = $1 AND r.code IN ('FACULTY', 'HOD')`,
      [deptId]
    ),
    db.query('SELECT COUNT(*)::int AS count FROM subjects WHERE department_id = $1', [deptId]),
    db.query(
      `SELECT COUNT(*)::int AS count
       FROM class_allocations ca
       JOIN subjects s ON s.id = ca.subject_id
       WHERE s.department_id = $1
         AND ca.is_active = TRUE`,
      [deptId]
    ),
    db.query(
      `SELECT
         COUNT(*) FILTER (WHERE ar.status = 'P')::int AS present,
         COUNT(*)::int AS total
       FROM attendance_records ar
       JOIN student_profiles sp ON sp.id = ar.student_profile_id
       JOIN subjects s ON s.id = ar.subject_id
       JOIN programs p ON p.id = sp.program_id
       WHERE p.department_id = $1 AND ar.status IN ('P', 'A')
         AND ${sqlBatchMatches('sp.admission_batch', 's.admission_batch')}`,
      [deptId]
    ),
    db.query(
      `SELECT sp.id, u.name, sp.roll_number,
              COUNT(*) FILTER (WHERE ar.status = 'P')::int AS present,
              COUNT(*)::int AS total
       FROM attendance_records ar
       JOIN student_profiles sp ON sp.id = ar.student_profile_id
       JOIN subjects s ON s.id = ar.subject_id
       JOIN users u ON u.id = sp.user_id
       JOIN programs p ON p.id = sp.program_id
       WHERE p.department_id = $1 AND ar.status IN ('P', 'A')
         AND ${sqlBatchMatches('sp.admission_batch', 's.admission_batch')}
       GROUP BY sp.id, u.name, sp.roll_number
       HAVING (COUNT(*) FILTER (WHERE ar.status = 'P'))::numeric / COUNT(*) < $2
       ORDER BY sp.roll_number`,
      [deptId, DEFAULTER_THRESHOLD]
    ),
    db.query(
      `SELECT u.id, u.name, fp.short_code
       FROM faculty_profiles fp
       JOIN users u ON u.id = fp.user_id
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN class_allocations ca ON ca.faculty_id = u.id AND ca.is_active = TRUE
       WHERE fp.department_id = $1 AND r.code IN ('FACULTY', 'HOD') AND ca.id IS NULL
       ORDER BY fp.short_code`,
      [deptId]
    ),
    db.query(
      `SELECT al.id, al.action, al.entity_type, al.entity_id, al.details, al.created_at,
              u.name AS actor_name, al.actor_role
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_user_id
       WHERE al.actor_user_id = $1 OR al.details->>'departmentId' = $2::text
       ORDER BY al.created_at DESC
       LIMIT 8`,
      [userId, String(deptId)]
    ),
  ]);

  const attendanceRow = attendance.rows[0] || { present: 0, total: 0 };
  const defaulterRows = defaulters.rows;

  return {
    department,
    stats: {
      students: students.rows[0]?.count || 0,
      faculty: faculty.rows[0]?.count || 0,
      subjects: subjects.rows[0]?.count || 0,
      allocations: allocations.rows[0]?.count || 0,
      attendance: attendancePercent(attendanceRow.present, attendanceRow.total),
      defaulters: defaulterRows.length,
    },
    attention: buildAttentionItems({
      defaulters: defaulterRows,
      facultyWithoutAllocation: facultyWithoutAllocation.rows,
    }),
    activity: formatActivityRows(activity.rows),
  };
}

module.exports = {
  DEFAULTER_THRESHOLD,
  attendancePercent,
  buildAttentionItems,
  formatActivityRows,
  getDashboard,
};
