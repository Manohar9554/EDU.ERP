-- 018_academic_terms.sql
-- Academic term model: ODD covers semesters 1/3/5/7, EVEN covers 2/4/6/8.
-- Parity is always derived from the semester number and is never stored on this table.

CREATE TABLE IF NOT EXISTS academic_terms (
  id SERIAL PRIMARY KEY,
  academic_year_id INT NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  term_type VARCHAR(8) NOT NULL CHECK (term_type IN ('ODD', 'EVEN')),
  starts_on DATE,
  ends_on DATE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (academic_year_id, term_type)
);

-- Only one active term at a time, across every academic year.
CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_terms_single_active
  ON academic_terms(is_active)
  WHERE is_active = TRUE;

-- Create the ODD/EVEN pair for every academic year that already exists.
-- Dates are derived from the "YYYY-YY" label, falling back to the academic year dates.
INSERT INTO academic_terms (academic_year_id, term_type, starts_on, ends_on)
SELECT
  ay.id,
  v.term_type,
  CASE
    WHEN ay.label ~ '^[0-9]{4}' THEN
      CASE WHEN v.term_type = 'ODD'
        THEN make_date(substr(ay.label, 1, 4)::int, 7, 1)
        ELSE make_date(substr(ay.label, 1, 4)::int + 1, 1, 1)
      END
    ELSE ay.starts_on
  END,
  CASE
    WHEN ay.label ~ '^[0-9]{4}' THEN
      CASE WHEN v.term_type = 'ODD'
        THEN make_date(substr(ay.label, 1, 4)::int, 12, 31)
        ELSE make_date(substr(ay.label, 1, 4)::int + 1, 6, 30)
      END
    ELSE ay.ends_on
  END
FROM academic_years ay
CROSS JOIN (VALUES ('ODD'), ('EVEN')) AS v(term_type)
ON CONFLICT (academic_year_id, term_type) DO NOTHING;

-- Pick one active term for the active academic year using the current month.
-- Semesters 1/3/5/7 run July-December (ODD); 2/4/6/8 run January-June (EVEN).
UPDATE academic_terms t
SET is_active = TRUE,
    updated_at = NOW()
WHERE t.id = (
  SELECT t2.id
  FROM academic_terms t2
  JOIN academic_years ay ON ay.id = t2.academic_year_id
  WHERE ay.is_active = TRUE
    AND t2.term_type = CASE
      WHEN EXTRACT(MONTH FROM CURRENT_DATE) BETWEEN 1 AND 6 THEN 'EVEN'
      ELSE 'ODD'
    END
  ORDER BY t2.id
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM academic_terms WHERE is_active = TRUE);

-- If no academic year is active, activate the newest ODD term so the workspace
-- still has a deterministic default.
UPDATE academic_terms t
SET is_active = TRUE,
    updated_at = NOW()
WHERE t.id = (
  SELECT t2.id
  FROM academic_terms t2
  JOIN academic_years ay ON ay.id = t2.academic_year_id
  WHERE t2.term_type = 'ODD'
  ORDER BY ay.label DESC
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM academic_terms WHERE is_active = TRUE);

-- Link allocations to the term that matches their academic year + semester parity.
ALTER TABLE class_allocations
  ADD COLUMN IF NOT EXISTS term_id INT REFERENCES academic_terms(id) ON DELETE SET NULL;

UPDATE class_allocations ca
SET term_id = t.id,
    updated_at = NOW()
FROM divisions d
JOIN academic_terms t
  ON t.term_type = CASE WHEN d.semester % 2 = 1 THEN 'ODD' ELSE 'EVEN' END
WHERE ca.division_id = d.id
  AND ca.term_id IS NULL
  AND t.academic_year_id = COALESCE(
    ca.academic_year_id,
    d.academic_year_id,
    (SELECT ay.id FROM academic_years ay WHERE ay.is_active = TRUE ORDER BY ay.id LIMIT 1)
  );

-- Fallback for rows that have no academic year at all: use the newest term with
-- the correct parity. Existing allocations are never deleted or changed otherwise.
UPDATE class_allocations ca
SET term_id = t.id,
    updated_at = NOW()
FROM divisions d
JOIN academic_terms t
  ON t.term_type = CASE WHEN d.semester % 2 = 1 THEN 'ODD' ELSE 'EVEN' END
JOIN academic_years ay ON ay.id = t.academic_year_id
WHERE ca.division_id = d.id
  AND ca.term_id IS NULL
  AND t.id = (
    SELECT t2.id
    FROM academic_terms t2
    JOIN academic_years ay2 ON ay2.id = t2.academic_year_id
    WHERE t2.term_type = t.term_type
    ORDER BY ay2.label DESC
    LIMIT 1
  );

CREATE INDEX IF NOT EXISTS idx_class_allocations_term_id
  ON class_allocations(term_id);

-- term:manage is granted to SUPER_ADMIN only.
INSERT INTO permissions (code, resource, action, description)
VALUES ('term:manage', 'term', 'manage', 'Switch the active academic term')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code = 'SUPER_ADMIN'
  AND p.code = 'term:manage'
ON CONFLICT (role_id, permission_id) DO NOTHING;

DELETE FROM role_permissions rp
USING roles r, permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND p.code = 'term:manage'
  AND r.code <> 'SUPER_ADMIN';
