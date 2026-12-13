-- 022_workload_settings.sql
-- Configurable workload settings table (default 18 weekly hours, no invented minimum).
-- Per-faculty max_weekly_hours overrides continue to live on faculty_profiles.max_weekly_hours.
--
-- Rollback:
--   DROP TABLE IF EXISTS workload_settings;

CREATE TABLE IF NOT EXISTS workload_settings (
  id SERIAL PRIMARY KEY,
  department_id INT UNIQUE REFERENCES departments(id) ON DELETE CASCADE,
  default_max_weekly_hours INT NOT NULL DEFAULT 18
    CHECK (default_max_weekly_hours BETWEEN 1 AND 48),
  enforce_hard_cap BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by INT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workload_settings_single_global
  ON workload_settings ((department_id IS NULL))
  WHERE department_id IS NULL;

-- Baseline institution row derived from existing faculty_profiles.max_weekly_hours = 18.
INSERT INTO workload_settings (department_id, default_max_weekly_hours, enforce_hard_cap)
SELECT NULL, 18, TRUE
WHERE NOT EXISTS (SELECT 1 FROM workload_settings WHERE department_id IS NULL);
