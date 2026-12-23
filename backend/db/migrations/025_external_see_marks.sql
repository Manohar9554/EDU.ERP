-- 025_external_see_marks.sql
-- Store external (SEE) marks per student per subject per term, and add nullable
-- CE/SEE breakdown columns to exam_result_courses for newly published results.
--
-- Rollback:
--   ALTER TABLE exam_result_courses
--     DROP COLUMN IF EXISTS percentage,
--     DROP COLUMN IF EXISTS total_marks_max,
--     DROP COLUMN IF EXISTS total_marks_obtained,
--     DROP COLUMN IF EXISTS see_max,
--     DROP COLUMN IF EXISTS see_marks,
--     DROP COLUMN IF EXISTS ce_max,
--     DROP COLUMN IF EXISTS ce_marks;
--   DROP INDEX IF EXISTS idx_student_subject_see_marks_scope;
--   DROP TABLE IF EXISTS student_subject_see_marks;

CREATE TABLE IF NOT EXISTS student_subject_see_marks (
  id SERIAL PRIMARY KEY,
  term_id INT NOT NULL REFERENCES academic_terms(id) ON DELETE CASCADE,
  division_id INT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  student_profile_id INT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  raw_value VARCHAR(8)
    CHECK (raw_value IS NULL OR raw_value = 'AB' OR raw_value ~ '^\d{1,2}(\.\d)?$'),
  updated_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (term_id, subject_id, student_profile_id)
);

CREATE INDEX IF NOT EXISTS idx_student_subject_see_marks_scope
  ON student_subject_see_marks (term_id, division_id, subject_id);

ALTER TABLE exam_result_courses
  ADD COLUMN IF NOT EXISTS ce_marks NUMERIC(5, 2) CHECK (ce_marks IS NULL OR ce_marks >= 0),
  ADD COLUMN IF NOT EXISTS ce_max NUMERIC(5, 2) CHECK (ce_max IS NULL OR ce_max > 0),
  ADD COLUMN IF NOT EXISTS see_marks NUMERIC(5, 2) CHECK (see_marks IS NULL OR see_marks >= 0),
  ADD COLUMN IF NOT EXISTS see_max NUMERIC(5, 2) CHECK (see_max IS NULL OR see_max > 0),
  ADD COLUMN IF NOT EXISTS total_marks_obtained NUMERIC(5, 2) CHECK (total_marks_obtained IS NULL OR total_marks_obtained >= 0),
  ADD COLUMN IF NOT EXISTS total_marks_max NUMERIC(5, 2) CHECK (total_marks_max IS NULL OR total_marks_max > 0),
  ADD COLUMN IF NOT EXISTS percentage NUMERIC(5, 2) CHECK (percentage IS NULL OR percentage BETWEEN 0 AND 100);
