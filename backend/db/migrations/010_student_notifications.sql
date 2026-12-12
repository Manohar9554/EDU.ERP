-- 010_student_notifications.sql
-- Per-student notifications for faculty-published marks, absent/<75% attendance alerts, and study materials.

CREATE TABLE IF NOT EXISTS student_notifications (
  id SERIAL PRIMARY KEY,
  student_profile_id INT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  department_id INT REFERENCES departments(id) ON DELETE CASCADE,
  subject_id INT REFERENCES subjects(id) ON DELETE CASCADE,
  allocation_id INT REFERENCES class_allocations(id) ON DELETE SET NULL,
  material_id INT REFERENCES study_materials(id) ON DELETE SET NULL,
  attendance_session_id INT REFERENCES attendance_sessions(id) ON DELETE SET NULL,
  category VARCHAR(24) NOT NULL CHECK (category IN ('MARKS', 'ATTENDANCE', 'MATERIAL')),
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_notifications_unread
  ON student_notifications (student_profile_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_notifications_category
  ON student_notifications (student_profile_id, category, created_at DESC);
