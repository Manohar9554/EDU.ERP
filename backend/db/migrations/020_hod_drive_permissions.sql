-- 020_hod_drive_permissions.sql
-- Ensure HOD role holds drive:read and drive:manage so department HODs can still manage
-- study materials when a faculty member's allocation is removed.

INSERT INTO permissions (code, resource, action, description)
VALUES
  ('drive:read',   'drive', 'read',   'Browse and download study materials'),
  ('drive:manage', 'drive', 'manage', 'Upload, organize, edit, and delete study materials')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('drive:read', 'drive:manage')
WHERE r.code = 'HOD'
ON CONFLICT (role_id, permission_id) DO NOTHING;
