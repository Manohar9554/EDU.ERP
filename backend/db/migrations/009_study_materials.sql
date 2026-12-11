-- 009_study_materials.sql
-- Study materials uploaded by faculty and accessible to students for current and previous semesters.

CREATE TABLE IF NOT EXISTS study_materials (
  id SERIAL PRIMARY KEY,
  department_id INT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  program_id INT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  semester INT NOT NULL CHECK (semester BETWEEN 1 AND 12),
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  unit_folder VARCHAR(120) NOT NULL DEFAULT 'General',
  title VARCHAR(180) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  material_type VARCHAR(24) NOT NULL DEFAULT 'NOTES'
    CHECK (material_type IN ('NOTES', 'LAB', 'SYLLABUS', 'PAPER', 'ASSIGNMENT', 'REFERENCE')),
  file_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
  file_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  uploaded_by INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_materials_program_sem
  ON study_materials (program_id, semester, subject_id, unit_folder);

CREATE INDEX IF NOT EXISTS idx_study_materials_faculty
  ON study_materials (uploaded_by, created_at DESC);
