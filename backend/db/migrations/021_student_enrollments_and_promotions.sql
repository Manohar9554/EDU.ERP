-- 021_student_enrollments_and_promotions.sql
-- Additive, non-destructive academic enrollment and promotion history tables.
-- Keeps student_profiles intact as the single stable student identity while
-- tracking per-semester/term enrollments and division/semester transitions.
--
-- Rollback (if ever required before dependent rows are relied upon):
--   DROP TABLE IF EXISTS promotion_history;
--   DROP TABLE IF EXISTS student_enrollments;

CREATE TABLE IF NOT EXISTS student_enrollments (
  id SERIAL PRIMARY KEY,
  student_profile_id INT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  term_id INT REFERENCES academic_terms(id) ON DELETE SET NULL,
  program_id INT NOT NULL REFERENCES programs(id) ON DELETE RESTRICT,
  semester INT NOT NULL CHECK (semester BETWEEN 1 AND 12),
  division_id INT REFERENCES divisions(id) ON DELETE SET NULL,
  teaching_group_id INT REFERENCES teaching_groups(id) ON DELETE SET NULL,
  admission_batch VARCHAR(16),
  enrollment_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (enrollment_status IN ('ACTIVE', 'PROMOTED', 'REASSIGNED', 'COMPLETED', 'DROPPED')),
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  effective_to DATE,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent two active enrollments for the same student in the same program.
CREATE UNIQUE INDEX IF NOT EXISTS idx_student_enrollments_single_active
  ON student_enrollments (student_profile_id, program_id)
  WHERE enrollment_status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_student_enrollments_student
  ON student_enrollments (student_profile_id, semester, enrollment_status);

CREATE INDEX IF NOT EXISTS idx_student_enrollments_scope
  ON student_enrollments (academic_year_id, term_id, program_id, semester, division_id);

CREATE TABLE IF NOT EXISTS promotion_history (
  id SERIAL PRIMARY KEY,
  student_profile_id INT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  from_enrollment_id INT REFERENCES student_enrollments(id) ON DELETE SET NULL,
  to_enrollment_id INT NOT NULL REFERENCES student_enrollments(id) ON DELETE RESTRICT,
  action_type VARCHAR(24) NOT NULL
    CHECK (action_type IN ('INITIAL_ENROLLMENT', 'PROMOTION', 'DIVISION_REASSIGN')),
  from_academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  to_academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  from_semester INT CHECK (from_semester IS NULL OR from_semester BETWEEN 1 AND 12),
  to_semester INT NOT NULL CHECK (to_semester BETWEEN 1 AND 12),
  from_division_id INT REFERENCES divisions(id) ON DELETE SET NULL,
  to_division_id INT REFERENCES divisions(id) ON DELETE SET NULL,
  from_teaching_group_id INT REFERENCES teaching_groups(id) ON DELETE SET NULL,
  to_teaching_group_id INT REFERENCES teaching_groups(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT '',
  approved_by INT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_promotion_history_student
  ON promotion_history (student_profile_id, approved_at DESC);

CREATE INDEX IF NOT EXISTS idx_promotion_history_enrollments
  ON promotion_history (from_enrollment_id, to_enrollment_id);

-- Non-destructive backfill: create one ACTIVE enrollment row for every existing
-- student_profiles row that does not already have an active enrollment.
WITH backfilled AS (
  INSERT INTO student_enrollments (
    student_profile_id,
    academic_year_id,
    term_id,
    program_id,
    semester,
    division_id,
    teaching_group_id,
    admission_batch,
    enrollment_status,
    effective_from
  )
  SELECT
    sp.id,
    COALESCE(
      d.academic_year_id,
      (SELECT ay.id FROM academic_years ay WHERE ay.is_active = TRUE ORDER BY ay.id LIMIT 1)
    ) AS academic_year_id,
    (
      SELECT t.id
      FROM academic_terms t
      WHERE t.academic_year_id = COALESCE(
        d.academic_year_id,
        (SELECT ay.id FROM academic_years ay WHERE ay.is_active = TRUE ORDER BY ay.id LIMIT 1)
      )
      AND t.term_type = CASE WHEN sp.semester % 2 = 1 THEN 'ODD' ELSE 'EVEN' END
      LIMIT 1
    ) AS term_id,
    sp.program_id,
    sp.semester,
    sp.division_id,
    sp.teaching_group_id,
    sp.admission_batch,
    'ACTIVE',
    COALESCE(sp.created_at::date, CURRENT_DATE)
  FROM student_profiles sp
  LEFT JOIN divisions d ON d.id = sp.division_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM student_enrollments se
    WHERE se.student_profile_id = sp.id
      AND se.program_id = sp.program_id
      AND se.enrollment_status = 'ACTIVE'
  )
  RETURNING id, student_profile_id, academic_year_id, semester, division_id, teaching_group_id, created_at
)
INSERT INTO promotion_history (
  student_profile_id,
  from_enrollment_id,
  to_enrollment_id,
  action_type,
  from_academic_year_id,
  to_academic_year_id,
  from_semester,
  to_semester,
  from_division_id,
  to_division_id,
  from_teaching_group_id,
  to_teaching_group_id,
  reason,
  approved_at
)
SELECT
  b.student_profile_id,
  NULL,
  b.id,
  'INITIAL_ENROLLMENT',
  NULL,
  b.academic_year_id,
  NULL,
  b.semester,
  NULL,
  b.division_id,
  NULL,
  b.teaching_group_id,
  'Backfilled active baseline enrollment from student_profiles (migration 021)',
  b.created_at
FROM backfilled b;
