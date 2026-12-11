-- 002_academic_structure.sql
-- Academic hierarchy & allocations: departments, academic_years, programs,
-- divisions, teaching_groups, subjects, faculty_profiles, student_profiles, class_allocations.

CREATE TABLE IF NOT EXISTS departments (
  id SERIAL PRIMARY KEY,
  code VARCHAR(20) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  hod_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS academic_years (
  id SERIAL PRIMARY KEY,
  label VARCHAR(20) UNIQUE NOT NULL,
  starts_on DATE,
  ends_on DATE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Allow at most one active academic year at a time.
CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_years_single_active
  ON academic_years(is_active)
  WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS programs (
  id SERIAL PRIMARY KEY,
  department_id INT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  code VARCHAR(24) UNIQUE NOT NULL,
  name VARCHAR(80) NOT NULL,
  total_semesters INT NOT NULL CHECK (total_semesters BETWEEN 1 AND 12),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_programs_department_id ON programs(department_id);

CREATE TABLE IF NOT EXISTS divisions (
  id SERIAL PRIMARY KEY,
  program_id INT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  semester INT NOT NULL CHECK (semester BETWEEN 1 AND 12),
  name VARCHAR(30) NOT NULL,
  stream VARCHAR(40) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (program_id, semester, name)
);

CREATE INDEX IF NOT EXISTS idx_divisions_program_sem ON divisions(program_id, semester);

CREATE TABLE IF NOT EXISTS teaching_groups (
  id SERIAL PRIMARY KEY,
  division_id INT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  group_type VARCHAR(24) NOT NULL DEFAULT 'DIVISION_CORE'
    CHECK (group_type IN ('DIVISION_CORE', 'LAB_BATCH', 'ELECTIVE_GROUP')),
  max_students INT CHECK (max_students IS NULL OR max_students > 0),
  room_code VARCHAR(20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (division_id, code)
);

CREATE INDEX IF NOT EXISTS idx_teaching_groups_division_id ON teaching_groups(division_id);

CREATE TABLE IF NOT EXISTS subjects (
  id SERIAL PRIMARY KEY,
  code VARCHAR(24) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  department_id INT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  program_id INT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  semester INT NOT NULL CHECK (semester BETWEEN 1 AND 12),
  credits INT NOT NULL DEFAULT 4 CHECK (credits BETWEEN 0 AND 12),
  is_elective BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subjects_program_sem ON subjects(program_id, semester);

CREATE TABLE IF NOT EXISTS faculty_profiles (
  id SERIAL PRIMARY KEY,
  user_id INT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  short_code VARCHAR(16) UNIQUE NOT NULL,
  department_id INT NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  designation VARCHAR(80) NOT NULL DEFAULT 'Assistant Professor',
  max_weekly_hours INT NOT NULL DEFAULT 18 CHECK (max_weekly_hours BETWEEN 1 AND 48),
  phone VARCHAR(20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_profiles (
  id SERIAL PRIMARY KEY,
  user_id INT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  roll_number VARCHAR(30) UNIQUE NOT NULL,
  program_id INT NOT NULL REFERENCES programs(id) ON DELETE RESTRICT,
  semester INT NOT NULL CHECK (semester BETWEEN 1 AND 12),
  division_id INT REFERENCES divisions(id) ON DELETE SET NULL,
  teaching_group_id INT REFERENCES teaching_groups(id) ON DELETE SET NULL,
  phone VARCHAR(20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_profiles_division_id ON student_profiles(division_id);

CREATE TABLE IF NOT EXISTS class_allocations (
  id SERIAL PRIMARY KEY,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  faculty_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  division_id INT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  teaching_group_id INT REFERENCES teaching_groups(id) ON DELETE SET NULL,
  room_code VARCHAR(20),
  weekly_hours INT NOT NULL DEFAULT 4 CHECK (weekly_hours BETWEEN 1 AND 24),
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One faculty assignment per (subject, division, optional teaching group).
CREATE UNIQUE INDEX IF NOT EXISTS idx_class_allocations_unique_group
  ON class_allocations (subject_id, division_id, COALESCE(teaching_group_id, 0));

CREATE INDEX IF NOT EXISTS idx_class_allocations_faculty_id ON class_allocations(faculty_id);
CREATE INDEX IF NOT EXISTS idx_class_allocations_division_id ON class_allocations(division_id);
