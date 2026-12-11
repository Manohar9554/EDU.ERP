-- 003_attendance_and_results.sql
-- Student attendance records and semester exam results.
-- Attendance rows are per student, subject, and calendar date.
-- Exam results are semester-level with subject-wise course grades.

CREATE TABLE IF NOT EXISTS attendance_records (
  id SERIAL PRIMARY KEY,
  student_profile_id INT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  status VARCHAR(2) NOT NULL CHECK (status IN ('P', 'A', 'NA')),
  marked_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_profile_id, subject_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_attendance_records_student_date
  ON attendance_records (student_profile_id, attendance_date DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_records_subject
  ON attendance_records (subject_id);

CREATE TABLE IF NOT EXISTS exam_results (
  id SERIAL PRIMARY KEY,
  student_profile_id INT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  semester INT NOT NULL CHECK (semester BETWEEN 1 AND 12),
  session_label VARCHAR(60) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PASS' CHECK (status IN ('PASS', 'FAIL', 'WITHHELD')),
  declared_on DATE,
  extra_credits INT NOT NULL DEFAULT 0 CHECK (extra_credits >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_profile_id, academic_year_id, semester, session_label)
);

CREATE INDEX IF NOT EXISTS idx_exam_results_student_semester
  ON exam_results (student_profile_id, semester);

CREATE TABLE IF NOT EXISTS exam_result_courses (
  id SERIAL PRIMARY KEY,
  exam_result_id INT NOT NULL REFERENCES exam_results(id) ON DELETE CASCADE,
  subject_id INT REFERENCES subjects(id) ON DELETE SET NULL,
  course_code VARCHAR(24) NOT NULL,
  course_title VARCHAR(160) NOT NULL,
  grade_point NUMERIC(4, 2) NOT NULL CHECK (grade_point BETWEEN 0 AND 10),
  grade VARCHAR(8) NOT NULL,
  credits INT NOT NULL CHECK (credits BETWEEN 0 AND 12),
  credit_points INT NOT NULL CHECK (credit_points >= 0),
  UNIQUE (exam_result_id, course_code)
);

CREATE INDEX IF NOT EXISTS idx_exam_result_courses_result
  ON exam_result_courses (exam_result_id);
