-- 004_hod_workspace.sql
-- Permissions required by the HOD workspace. Existing migrations are unchanged.
-- All statements are idempotent so the migration can be re-run safely.

INSERT INTO permissions (code, resource, action, description)
VALUES
  ('timetable:read', 'timetable', 'read', 'View department timetable slots'),
  ('timetable:create', 'timetable', 'create', 'Create timetable slots'),
  ('timetable:update', 'timetable', 'update', 'Update timetable slots'),
  ('timetable:delete', 'timetable', 'delete', 'Remove draft timetable slots'),
  ('timetable:publish', 'timetable', 'publish', 'Publish the department timetable'),
  ('attendance:read', 'attendance', 'read', 'Monitor department attendance records'),
  ('attendance:approve', 'attendance', 'approve', 'Approve or reject attendance corrections'),
  ('leave:read', 'leave', 'read', 'View faculty leave requests'),
  ('leave:approve', 'leave', 'approve', 'Approve or reject faculty leave requests'),
  ('scores:import', 'scores', 'import', 'Import internal marks from CSV/XLSX'),
  ('notice:update', 'notice', 'update', 'Edit department notices'),
  ('notice:delete', 'notice', 'delete', 'Remove department notices'),
  ('approval:request', 'approval', 'request', 'Submit department requests for Principal approval')
ON CONFLICT (code) DO NOTHING;

-- The seed is the source of truth for the baseline matrix; these grants keep a
-- fresh database correct before the first seed is run.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code = 'HOD'
  AND p.code IN (
    'user:create', 'user:update',
    'division:create', 'division:delete',
    'subject:delete',
    'timetable:read', 'timetable:create', 'timetable:update', 'timetable:delete', 'timetable:publish',
    'attendance:read', 'attendance:approve',
    'leave:read', 'leave:approve',
    'scores:import',
    'notice:update', 'notice:delete',
    'approval:request'
  )
ON CONFLICT (role_id, permission_id) DO NOTHING;
