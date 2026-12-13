-- 024_ce_approval_workflow.sql
-- Phase 3: HOD CE Marks Approval workflow scoped per (subject_id, division_id, term_id)
-- with immutable review history in ce_approval_reviews.
--
-- Rollback:
--   DROP INDEX IF EXISTS idx_ce_approval_reviews_approval;
--   DROP TABLE IF EXISTS ce_approval_reviews;
--   ALTER TABLE faculty_score_sheets DROP COLUMN IF EXISTS ce_approval_id;
--   DROP INDEX IF EXISTS idx_subject_ce_approvals_dept_status;
--   DROP TABLE IF EXISTS subject_ce_approvals;
--   -- (And restore faculty_score_sheets.status CHECK ('DRAFT', 'SUBMITTED') if reverting statuses.)

CREATE TABLE IF NOT EXISTS subject_ce_approvals (
  id SERIAL PRIMARY KEY,
  department_id INT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  term_id INT NOT NULL REFERENCES academic_terms(id) ON DELETE CASCADE,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  division_id INT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'SUBMITTED', 'RETURNED', 'APPROVED')),
  return_reason TEXT,
  submitted_by INT REFERENCES users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  reviewed_by INT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (subject_id, division_id, term_id)
);

CREATE INDEX IF NOT EXISTS idx_subject_ce_approvals_dept_status
  ON subject_ce_approvals (department_id, status, term_id);

CREATE TABLE IF NOT EXISTS ce_approval_reviews (
  id SERIAL PRIMARY KEY,
  approval_id INT NOT NULL REFERENCES subject_ce_approvals(id) ON DELETE CASCADE,
  action VARCHAR(24) NOT NULL CHECK (action IN ('SUBMITTED', 'RETURNED', 'APPROVED')),
  from_status VARCHAR(16) NOT NULL CHECK (from_status IN ('DRAFT', 'SUBMITTED', 'RETURNED', 'APPROVED')),
  to_status VARCHAR(16) NOT NULL CHECK (to_status IN ('DRAFT', 'SUBMITTED', 'RETURNED', 'APPROVED')),
  actor_user_id INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (action <> 'RETURNED' OR (reason IS NOT NULL AND LENGTH(BTRIM(reason)) > 0))
);

CREATE INDEX IF NOT EXISTS idx_ce_approval_reviews_approval
  ON ce_approval_reviews (approval_id, created_at DESC, id DESC);

-- Extend faculty_score_sheets status check to align with RETURNED & APPROVED while preserving all rows.
DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT con.conname
  INTO c_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  WHERE rel.relname = 'faculty_score_sheets'
    AND con.contype = 'c'
    AND pg_get_constraintdef(con.oid) ILIKE '%status%';

  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE faculty_score_sheets DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE faculty_score_sheets
  ADD CONSTRAINT chk_faculty_score_sheets_status
    CHECK (status IN ('DRAFT', 'SUBMITTED', 'RETURNED', 'APPROVED')),
  ADD COLUMN IF NOT EXISTS ce_approval_id INT REFERENCES subject_ce_approvals(id) ON DELETE SET NULL;

-- Backfill one subject_ce_approvals row per existing (subject_id, division_id, term_id) cleanly.
INSERT INTO subject_ce_approvals
  (department_id, academic_year_id, term_id, subject_id, division_id, status, submitted_by, submitted_at, created_at, updated_at)
SELECT DISTINCT ON (fss.subject_id, fss.division_id, resolved_term.term_id)
  fss.department_id,
  COALESCE(fss.academic_year_id, ca.academic_year_id, resolved_term.academic_year_id),
  resolved_term.term_id,
  fss.subject_id,
  fss.division_id,
  CASE
    WHEN EXISTS (
      SELECT 1
      FROM faculty_score_sheets f2
      JOIN class_allocations ca2 ON ca2.id = f2.allocation_id
      WHERE f2.subject_id = fss.subject_id
        AND f2.division_id = fss.division_id
        AND COALESCE(ca2.term_id, resolved_term.term_id) = resolved_term.term_id
        AND f2.status = 'SUBMITTED'
    ) THEN 'SUBMITTED'
    ELSE fss.status
  END AS status,
  fss.submitted_by,
  fss.submitted_at,
  fss.created_at,
  fss.updated_at
FROM faculty_score_sheets fss
JOIN class_allocations ca ON ca.id = fss.allocation_id
JOIN divisions d ON d.id = fss.division_id
CROSS JOIN LATERAL (
  SELECT
    COALESCE(
      ca.term_id,
      (
        SELECT t.id
        FROM academic_terms t
        WHERE t.term_type = CASE WHEN d.semester % 2 = 1 THEN 'ODD' ELSE 'EVEN' END
        ORDER BY t.is_active DESC, t.id DESC
        LIMIT 1
      )
    ) AS term_id,
    ca.academic_year_id
) resolved_term
WHERE resolved_term.term_id IS NOT NULL
ORDER BY fss.subject_id, fss.division_id, resolved_term.term_id,
         CASE WHEN fss.status = 'SUBMITTED' THEN 0 ELSE 1 END,
         fss.updated_at DESC
ON CONFLICT (subject_id, division_id, term_id) DO NOTHING;

-- Link existing faculty_score_sheets to their canonical subject_ce_approvals row.
UPDATE faculty_score_sheets fss
SET ce_approval_id = sca.id
FROM class_allocations ca, subject_ce_approvals sca
WHERE fss.allocation_id = ca.id
  AND fss.subject_id = sca.subject_id
  AND fss.division_id = sca.division_id
  AND sca.term_id = ca.term_id
  AND fss.ce_approval_id IS NULL;

-- Backfill initial SUBMITTED review log entries for already-submitted sheets without duplicating.
INSERT INTO ce_approval_reviews (approval_id, action, from_status, to_status, actor_user_id, created_at)
SELECT
  sca.id,
  'SUBMITTED',
  'DRAFT',
  'SUBMITTED',
  COALESCE(sca.submitted_by, (SELECT u.id FROM users u ORDER BY u.id LIMIT 1)),
  COALESCE(sca.submitted_at, sca.updated_at, NOW())
FROM subject_ce_approvals sca
WHERE sca.status = 'SUBMITTED'
  AND NOT EXISTS (
    SELECT 1 FROM ce_approval_reviews r WHERE r.approval_id = sca.id
  );
