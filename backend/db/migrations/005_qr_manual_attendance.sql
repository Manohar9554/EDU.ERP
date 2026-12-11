-- 005_qr_manual_attendance.sql
-- GPS-verified rotating QR and manual attendance sessions (no IP restrictions).

ALTER TABLE departments
  ADD COLUMN IF NOT EXISTS campus_lat NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS campus_lng NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS geo_radius_meters INT NOT NULL DEFAULT 150;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_departments_geo_radius'
  ) THEN
    ALTER TABLE departments
      ADD CONSTRAINT chk_departments_geo_radius
      CHECK (geo_radius_meters BETWEEN 20 AND 5000);
  END IF;
END $$;

-- Grant attendance:mark to HOD so department heads teaching classes can open QR / manual sessions.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code = 'HOD'
  AND p.code = 'attendance:mark'
ON CONFLICT (role_id, permission_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS attendance_sessions (
  id SERIAL PRIMARY KEY,
  department_id INT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  allocation_id INT REFERENCES class_allocations(id) ON DELETE SET NULL,
  academic_year_id INT REFERENCES academic_years(id) ON DELETE SET NULL,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  division_id INT NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  teaching_group_id INT REFERENCES teaching_groups(id) ON DELETE SET NULL,
  faculty_user_id INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  session_date DATE NOT NULL DEFAULT CURRENT_DATE,
  mode VARCHAR(16) NOT NULL CHECK (mode IN ('QR', 'MANUAL')),
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CLOSED')),
  qr_secret VARCHAR(128),
  qr_rotation_seconds INT NOT NULL DEFAULT 15 CHECK (qr_rotation_seconds BETWEEN 5 AND 120),
  require_location BOOLEAN NOT NULL DEFAULT TRUE,
  center_lat NUMERIC(9, 6),
  center_lng NUMERIC(9, 6),
  radius_meters INT NOT NULL DEFAULT 150 CHECK (radius_meters BETWEEN 20 AND 5000),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  closed_by INT REFERENCES users(id) ON DELETE SET NULL,
  notes VARCHAR(255)
);

CREATE INDEX IF NOT EXISTS idx_attendance_sessions_dept_date
  ON attendance_sessions (department_id, session_date DESC, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_sessions_active
  ON attendance_sessions (status, expires_at);

CREATE TABLE IF NOT EXISTS attendance_session_scans (
  id SERIAL PRIMARY KEY,
  session_id INT NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  student_profile_id INT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  status VARCHAR(2) NOT NULL CHECK (status IN ('P', 'A', 'NA')),
  marked_via VARCHAR(16) NOT NULL CHECK (marked_via IN ('QR', 'MANUAL')),
  student_lat NUMERIC(9, 6),
  student_lng NUMERIC(9, 6),
  gps_accuracy_meters NUMERIC(8, 2),
  distance_meters NUMERIC(10, 2),
  device_hash VARCHAR(64),
  marked_by INT REFERENCES users(id) ON DELETE SET NULL,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, student_profile_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_session_device_lock
  ON attendance_session_scans (session_id, device_hash)
  WHERE marked_via = 'QR' AND device_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_session_scans_session
  ON attendance_session_scans (session_id);
