-- 015_shared_component_marks_edit.sql
-- Step 2: Remove lecture-vs-lab component ownership split so any allocated faculty
-- covering a student can edit all CE components; distinguish unentered (NULL / Pending)
-- from an entered 0 mark in student_subject_component_marks.

DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT con.conname
  INTO c_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  WHERE rel.relname = 'assessment_components'
    AND con.contype = 'c'
    AND pg_get_constraintdef(con.oid) ILIKE '%owner_scope%';

  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE assessment_components DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE assessment_components
  ALTER COLUMN owner_scope SET DEFAULT 'shared',
  ADD CONSTRAINT chk_assessment_components_owner_scope
    CHECK (owner_scope IN ('shared', 'lecture', 'lab', 'system'));

UPDATE assessment_components
SET owner_scope = 'shared',
    updated_at = NOW()
WHERE owner_scope <> 'shared';

ALTER TABLE student_subject_component_marks
  ALTER COLUMN raw_value DROP NOT NULL,
  ALTER COLUMN raw_value DROP DEFAULT;

UPDATE student_subject_component_marks
SET raw_value = NULL,
    updated_at = NOW()
WHERE raw_value = '';
