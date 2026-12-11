-- 008_faculty_internal_scores.sql
-- Faculty internal assessment score sheets and per-student component marks.

CREATE TABLE IF NOT EXISTS faculty_score_sheets (
  id SERIAL PRIMARY KEY,
  department_id INT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  allocation_id INT UNIQUE NOT NULL REFERENCES class_allocations(id) ON DELETE CASCADE,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  division_id INT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  teaching_group_id INT REFERENCES teaching_groups(id) ON DELETE SET NULL,
  faculty_id INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  subject_type VARCHAR(16) NOT NULL DEFAULT 'theory' CHECK (subject_type IN ('theory', 'practical')),
  subject_total INT NOT NULL DEFAULT 100 CHECK (subject_total IN (50, 100)),
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED')),
  edit_count INT NOT NULL DEFAULT 0 CHECK (edit_count >= 0),
  submitted_at TIMESTAMPTZ,
  submitted_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_faculty_score_sheets_faculty
  ON faculty_score_sheets (faculty_id, status);

CREATE TABLE IF NOT EXISTS faculty_score_entries (
  id SERIAL PRIMARY KEY,
  sheet_id INT NOT NULL REFERENCES faculty_score_sheets(id) ON DELETE CASCADE,
  student_profile_id INT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  assignment_mark VARCHAR(8) NOT NULL DEFAULT '',
  viva_mark VARCHAR(8) NOT NULL DEFAULT '',
  journal_mark VARCHAR(8) NOT NULL DEFAULT '',
  practical_mark VARCHAR(8) NOT NULL DEFAULT '',
  mcq_mark VARCHAR(8) NOT NULL DEFAULT '',
  int1_mark VARCHAR(8) NOT NULL DEFAULT '',
  int2_mark VARCHAR(8) NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sheet_id, student_profile_id)
);

CREATE INDEX IF NOT EXISTS idx_faculty_score_entries_sheet
  ON faculty_score_entries (sheet_id);
