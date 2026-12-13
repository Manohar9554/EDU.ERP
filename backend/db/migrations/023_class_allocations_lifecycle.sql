-- 023_class_allocations_lifecycle.sql
-- Phase 2: Soft-end allocation lifecycle, effective dates, role (PRIMARY / CO_TEACHER),
-- and active-only partial unique indexes for co-teaching and historical reassignments.
--
-- Rollback (ensure at most one row per (subject_id, division_id, COALESCE(teaching_group_id, 0)) first):
--   DROP INDEX IF EXISTS idx_class_allocations_active_lookup;
--   DROP INDEX IF EXISTS idx_class_allocations_active_faculty;
--   DROP INDEX IF EXISTS idx_class_allocations_active_primary;
--   ALTER TABLE class_allocations
--     DROP CONSTRAINT IF EXISTS chk_class_allocations_active_dates,
--     DROP CONSTRAINT IF EXISTS chk_class_allocations_role,
--     DROP COLUMN IF EXISTS role,
--     DROP COLUMN IF EXISTS effective_to,
--     DROP COLUMN IF EXISTS effective_from,
--     DROP COLUMN IF EXISTS is_active;
--   CREATE UNIQUE INDEX IF NOT EXISTS idx_class_allocations_unique_group
--     ON class_allocations (subject_id, division_id, COALESCE(teaching_group_id, 0));

DROP INDEX IF EXISTS idx_class_allocations_unique_group;

ALTER TABLE class_allocations
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS effective_to DATE,
  ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'PRIMARY';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_class_allocations_role'
  ) THEN
    ALTER TABLE class_allocations
      ADD CONSTRAINT chk_class_allocations_role
      CHECK (role IN ('PRIMARY', 'CO_TEACHER'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_class_allocations_active_dates'
  ) THEN
    ALTER TABLE class_allocations
      ADD CONSTRAINT chk_class_allocations_active_dates
      CHECK (
        (is_active = TRUE AND effective_to IS NULL)
        OR (is_active = FALSE AND effective_to IS NOT NULL)
      );
  END IF;
END $$;

-- Only one active PRIMARY allocation per (subject, division, optional teaching group).
CREATE UNIQUE INDEX IF NOT EXISTS idx_class_allocations_active_primary
  ON class_allocations (subject_id, division_id, COALESCE(teaching_group_id, 0))
  WHERE is_active = TRUE AND role = 'PRIMARY';

-- Same faculty member cannot hold two active rows for the exact same (subject, division, group).
CREATE UNIQUE INDEX IF NOT EXISTS idx_class_allocations_active_faculty
  ON class_allocations (subject_id, division_id, COALESCE(teaching_group_id, 0), faculty_id)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_class_allocations_active_lookup
  ON class_allocations (is_active, term_id, faculty_id);
