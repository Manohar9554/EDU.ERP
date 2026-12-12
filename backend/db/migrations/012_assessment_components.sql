-- 012_assessment_components.sql
-- Configurable assessment profiles and components (Ganpat University BCA Honors).
-- Component rules (plain, best_of, attendance_slab), maxima, and attendance slabs live in DB config.

CREATE TABLE IF NOT EXISTS assessment_profiles (
  code VARCHAR(24) PRIMARY KEY CHECK (code IN ('theory-50', 'theory-100', 'practical')),
  label VARCHAR(64) NOT NULL,
  has_practical BOOLEAN NOT NULL,
  subject_total INT NOT NULL CHECK (subject_total IN (50, 100)),
  ce_max INT NOT NULL CHECK (ce_max IN (25, 50)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assessment_components (
  id SERIAL PRIMARY KEY,
  profile_code VARCHAR(24) NOT NULL REFERENCES assessment_profiles(code) ON DELETE CASCADE,
  component_key VARCHAR(32) NOT NULL,
  label VARCHAR(64) NOT NULL,
  max_marks NUMERIC(5,2) NOT NULL CHECK (max_marks > 0),
  rule VARCHAR(24) NOT NULL CHECK (rule IN ('plain', 'best_of', 'attendance_slab')),
  owner_scope VARCHAR(16) NOT NULL DEFAULT 'lecture' CHECK (owner_scope IN ('lecture', 'lab', 'system')),
  sort_order INT NOT NULL DEFAULT 1,
  rule_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (profile_code, component_key)
);

CREATE INDEX IF NOT EXISTS idx_assessment_components_profile
  ON assessment_components (profile_code, sort_order);

INSERT INTO assessment_profiles (code, label, has_practical, subject_total, ce_max)
VALUES
  ('theory-50',  'Theory (50 marks · CE 25)',  FALSE,  50, 25),
  ('theory-100', 'Theory (100 marks · CE 50)', FALSE, 100, 50),
  ('practical',  'Practical (100 marks · CE 50)', TRUE, 100, 50)
ON CONFLICT (code) DO UPDATE
  SET label = EXCLUDED.label,
      has_practical = EXCLUDED.has_practical,
      subject_total = EXCLUDED.subject_total,
      ce_max = EXCLUDED.ce_max,
      updated_at = NOW();

INSERT INTO assessment_components
  (profile_code, component_key, label, max_marks, rule, owner_scope, sort_order, rule_config)
VALUES
  -- theory-50 (ce_max = 25): Assignment 5 + Viva 5 + Internal Assessment (best of IA-1/IA-2 /20 scaled to 10) + Attendance 5 = 25
  ('theory-50', 'assignment', 'Assignment-1', 5, 'plain', 'lecture', 1, '{}'::jsonb),
  ('theory-50', 'viva', 'Viva-1', 5, 'plain', 'lecture', 2, '{}'::jsonb),
  (
    'theory-50',
    'internal_best',
    'Internal Assessment',
    10,
    'best_of',
    'lecture',
    3,
    '{"inputs":[{"key":"int1","label":"IA-1","max":20},{"key":"int2","label":"IA-2","max":20}],"scaleFrom":20,"scaleTo":10}'::jsonb
  ),
  (
    'theory-50',
    'attendance',
    'Attendance',
    5,
    'attendance_slab',
    'system',
    4,
    '{"slabs":[[70,5],[55,4],[40,3],[25,2],[10,1],[0,0]]}'::jsonb
  ),

  -- theory-100 (ce_max = 50): Assignment 10 + MCQ 10 + Viva 5 + Internal Assessment 20 + Attendance 5 = 50
  ('theory-100', 'assignment', 'Assignment-1', 10, 'plain', 'lecture', 1, '{}'::jsonb),
  ('theory-100', 'mcq', 'MCQ-1', 10, 'plain', 'lecture', 2, '{}'::jsonb),
  ('theory-100', 'viva', 'Viva-1', 5, 'plain', 'lecture', 3, '{}'::jsonb),
  (
    'theory-100',
    'internal_best',
    'Internal Assessment',
    20,
    'best_of',
    'lecture',
    4,
    '{"inputs":[{"key":"int1","label":"IA-1","max":20},{"key":"int2","label":"IA-2","max":20}],"scaleFrom":20,"scaleTo":20}'::jsonb
  ),
  (
    'theory-100',
    'attendance',
    'Attendance',
    5,
    'attendance_slab',
    'system',
    5,
    '{"slabs":[[70,5],[55,4],[40,3],[25,2],[10,1],[0,0]]}'::jsonb
  ),

  -- practical (ce_max = 50): Assignment 5 + Journal 5 + Practical 10 + Viva 5 + Internal Assessment 20 + Attendance 5 = 50
  ('practical', 'assignment', 'Assignment-1', 5, 'plain', 'lecture', 1, '{}'::jsonb),
  ('practical', 'journal', 'Journal-1', 5, 'plain', 'lab', 2, '{}'::jsonb),
  ('practical', 'practical', 'Practical-1', 10, 'plain', 'lab', 3, '{}'::jsonb),
  ('practical', 'viva', 'Viva-1', 5, 'plain', 'lab', 4, '{}'::jsonb),
  (
    'practical',
    'internal_best',
    'Internal Assessment',
    20,
    'best_of',
    'lecture',
    5,
    '{"inputs":[{"key":"int1","label":"IA-1","max":20},{"key":"int2","label":"IA-2","max":20}],"scaleFrom":20,"scaleTo":20}'::jsonb
  ),
  (
    'practical',
    'attendance',
    'Attendance',
    5,
    'attendance_slab',
    'system',
    6,
    '{"slabs":[[70,5],[55,4],[40,3],[25,2],[10,1],[0,0]]}'::jsonb
  )
ON CONFLICT (profile_code, component_key) DO UPDATE
  SET label = EXCLUDED.label,
      max_marks = EXCLUDED.max_marks,
      rule = EXCLUDED.rule,
      owner_scope = EXCLUDED.owner_scope,
      sort_order = EXCLUDED.sort_order,
      rule_config = EXCLUDED.rule_config,
      updated_at = NOW();

DO $$
DECLARE
  bad_profile RECORD;
BEGIN
  SELECT ap.code, ap.ce_max, COALESCE(SUM(ac.max_marks), 0) AS comp_sum
  INTO bad_profile
  FROM assessment_profiles ap
  LEFT JOIN assessment_components ac ON ac.profile_code = ap.code
  GROUP BY ap.code, ap.ce_max
  HAVING COALESCE(SUM(ac.max_marks), 0) <> ap.ce_max
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Assessment profile % component sum (%) does not equal ce_max (%)',
      bad_profile.code, bad_profile.comp_sum, bad_profile.ce_max;
  END IF;
END $$;
