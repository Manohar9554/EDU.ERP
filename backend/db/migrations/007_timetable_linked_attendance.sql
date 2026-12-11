-- 007_timetable_linked_attendance.sql
-- Links QR/manual attendance sessions to specific timetable period slots.

ALTER TABLE attendance_sessions
  ADD COLUMN IF NOT EXISTS timetable_slot_id INT REFERENCES timetable_slots(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_sessions_slot_date
  ON attendance_sessions (timetable_slot_id, session_date DESC);
