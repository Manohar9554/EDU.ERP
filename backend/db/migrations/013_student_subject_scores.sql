-- 013_student_subject_scores.sql
-- Store component marks once per student per subject per component so lecture faculty
-- and lab-batch faculty fill their own components into the same shared student record.

CREATE TABLE IF NOT EXISTS student_subject_component_marks (
  id SERIAL PRIMARY KEY,
  student_profile_id INT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  component_key VARCHAR(32) NOT NULL,
  raw_value VARCHAR(8) NOT NULL DEFAULT '',
  updated_by INT REFERENCES users(id) ON DELETE SET NULL,
  source_allocation_id INT REFERENCES class_allocations(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_profile_id, subject_id, component_key)
);

CREATE INDEX IF NOT EXISTS idx_student_subject_comp_marks_subj
  ON student_subject_component_marks (subject_id, student_profile_id);

-- Backfill any existing marks already saved in legacy allocation sheets (non-destructive).
INSERT INTO student_subject_component_marks
  (student_profile_id, subject_id, academic_year_id, component_key, raw_value, updated_by, source_allocation_id, updated_at)
SELECT
  fse.student_profile_id,
  fss.subject_id,
  fss.academic_year_id,
  kv.component_key,
  kv.raw_value,
  fss.faculty_id,
  fss.allocation_id,
  COALESCE(fse.updated_at, NOW())
FROM faculty_score_entries fse
JOIN faculty_score_sheets fss ON fss.id = fse.sheet_id
CROSS JOIN LATERAL (
  VALUES
    ('assignment', fse.assignment_mark),
    ('viva',       fse.viva_mark),
    ('journal',    fse.journal_mark),
    ('practical',  fse.practical_mark),
    ('mcq',        fse.mcq_mark),
    ('int1',       fse.int1_mark),
    ('int2',       fse.int2_mark)
) AS kv(component_key, raw_value)
WHERE kv.raw_value IS NOT NULL AND kv.raw_value <> ''
ON CONFLICT (student_profile_id, subject_id, component_key) DO NOTHING;
