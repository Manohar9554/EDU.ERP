-- 006_hod_timetable.sql
-- Department weekly timetable slots, clash-check indexes, and draft publish tracking.

ALTER TABLE departments
  ADD COLUMN IF NOT EXISTS timetable_dirty BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS timetable_slots (
  id SERIAL PRIMARY KEY,
  department_id INT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  allocation_id INT REFERENCES class_allocations(id) ON DELETE SET NULL,
  program_id INT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  semester INT NOT NULL CHECK (semester BETWEEN 1 AND 12),
  division_id INT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  teaching_group_id INT REFERENCES teaching_groups(id) ON DELETE SET NULL,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  faculty_id INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  room_code VARCHAR(24) NOT NULL,
  slot_type VARCHAR(16) NOT NULL DEFAULT 'LECTURE'
    CHECK (slot_type IN ('LECTURE', 'LAB', 'TUTORIAL')),
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'PUBLISHED')),
  published_at TIMESTAMPTZ,
  published_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_timetable_slots_dept_day
  ON timetable_slots (department_id, day_of_week, start_time);

CREATE INDEX IF NOT EXISTS idx_timetable_slots_faculty_day
  ON timetable_slots (faculty_id, day_of_week, start_time);

CREATE INDEX IF NOT EXISTS idx_timetable_slots_division_day
  ON timetable_slots (division_id, day_of_week, start_time);
