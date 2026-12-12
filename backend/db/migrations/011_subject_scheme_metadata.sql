-- 011_subject_scheme_metadata.sql
-- Add teaching & examination scheme metadata to subjects per Ganpat University BCA Honors scheme.

ALTER TABLE subjects
  ADD COLUMN IF NOT EXISTS course_type VARCHAR(16) NOT NULL DEFAULT 'MAJOR'
    CHECK (course_type IN ('MAJOR', 'MINOR', 'IDC', 'AEC', 'IKS', 'SEC')),
  ADD COLUMN IF NOT EXISTS lecture_credits INT NOT NULL DEFAULT 4
    CHECK (lecture_credits BETWEEN 0 AND 12),
  ADD COLUMN IF NOT EXISTS practical_credits INT NOT NULL DEFAULT 0
    CHECK (practical_credits BETWEEN 0 AND 12),
  ADD COLUMN IF NOT EXISTS lecture_hours INT NOT NULL DEFAULT 4
    CHECK (lecture_hours BETWEEN 0 AND 24),
  ADD COLUMN IF NOT EXISTS practical_hours INT NOT NULL DEFAULT 0
    CHECK (practical_hours BETWEEN 0 AND 24),
  ADD COLUMN IF NOT EXISTS has_practical BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ce_max INT NOT NULL DEFAULT 50
    CHECK (ce_max IN (25, 50)),
  ADD COLUMN IF NOT EXISTS see_max INT NOT NULL DEFAULT 50
    CHECK (see_max IN (25, 50)),
  ADD COLUMN IF NOT EXISTS total_marks INT NOT NULL DEFAULT 100
    CHECK (total_marks IN (50, 100));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_subjects_total_marks'
      AND conrelid = 'subjects'::regclass
  ) THEN
    ALTER TABLE subjects
      ADD CONSTRAINT chk_subjects_total_marks CHECK (ce_max + see_max = total_marks);
  END IF;
END $$;
