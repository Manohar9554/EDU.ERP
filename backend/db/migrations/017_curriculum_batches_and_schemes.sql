-- 017_curriculum_batches_and_schemes.sql
-- 1. Support VAC course type, admission_batch, and source_document on subjects (teaching schemes).
-- 2. Add admission_batch to divisions and student_profiles (backfill demo students 24032211046 and 25032211001).
-- 3. Tag Sem 1 (2025-26 batch) without altering its curriculum values.
-- 4. Update Batch June 2024 Sem 3 (2024-25 batch, effective 2025-26) and insert Sem 2 (2024-25 batch).
--    Leave 2025-26 batch Sem 2 and Sem 3 empty until PDFs are provided.

DO $$
DECLARE
  con RECORD;
BEGIN
  FOR con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'subjects'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%course_type%'
  LOOP
    EXECUTE format('ALTER TABLE subjects DROP CONSTRAINT %I', con.conname);
  END LOOP;
END $$;

ALTER TABLE subjects
  ADD CONSTRAINT chk_subjects_course_type
    CHECK (course_type IN ('MAJOR', 'MINOR', 'IDC', 'AEC', 'IKS', 'SEC', 'VAC'));

ALTER TABLE subjects
  ADD COLUMN IF NOT EXISTS admission_batch VARCHAR(16),
  ADD COLUMN IF NOT EXISTS source_document VARCHAR(120);

-- Allow batch-scoped curriculum rows so future 2025-26 Sem 2/3 can coexist safely.
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_code_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'subjects_program_batch_code_key'
      AND conrelid = 'subjects'::regclass
  ) THEN
    ALTER TABLE subjects
      ADD CONSTRAINT subjects_program_batch_code_key
        UNIQUE NULLS NOT DISTINCT (program_id, admission_batch, code);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_subjects_batch_sem
  ON subjects (admission_batch, semester);

ALTER TABLE divisions
  ADD COLUMN IF NOT EXISTS admission_batch VARCHAR(16);

ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS admission_batch VARCHAR(16);

-- Backfill only the two demo students (assumes first two roll-number digits denote admission year).
UPDATE student_profiles
SET admission_batch = '2024-25',
    updated_at = NOW()
WHERE roll_number = '24032211046';

UPDATE student_profiles
SET admission_batch = '2025-26',
    updated_at = NOW()
WHERE roll_number = '25032211001';

-- Tag Sem 1 (2025-26 batch) source metadata only; keep all existing curriculum values untouched.
UPDATE subjects
SET admission_batch = '2025-26',
    source_document = 'Sem I 2025 batch PDF',
    updated_at = NOW()
WHERE semester = 1
  AND code IN ('U31A1LDP', 'U31A2BWP', 'U31C4DA', 'U31D5CS', 'U31G6IPL', 'U31F7OS', 'U31B3COA', 'U31B3DL');

-- Update / upsert Batch June 2024 Sem 3 (effective 2025-26) and insert Sem 2 (effective 2024-25).
DO $$
DECLARE
  v_dept_id INT;
  v_prog_id INT;
BEGIN
  SELECT id INTO v_dept_id FROM departments WHERE code = 'CS' LIMIT 1;
  SELECT id INTO v_prog_id FROM programs WHERE code = 'BCA' LIMIT 1;

  IF v_dept_id IS NULL OR v_prog_id IS NULL THEN
    RETURN;
  END IF;

  -- First tag existing Sem 3 rows with 2024-25 batch before upserting on (program_id, admission_batch, code).
  UPDATE subjects
  SET admission_batch = '2024-25'
  WHERE program_id = v_prog_id
    AND semester = 3
    AND admission_batch IS NULL
    AND code IN ('U33A1OOP', 'U33A2DFS', 'U33A3DBM', 'U33C4DMS', 'U33D5EES', 'U33E6SM', 'U33F7LBG');

  INSERT INTO subjects (
    code, name, department_id, program_id, semester, credits, is_elective,
    course_type, lecture_credits, practical_credits, lecture_hours, practical_hours,
    has_practical, ce_max, see_max, total_marks, admission_batch, source_document
  )
  VALUES
    -- Batch June 2024 · Sem 2 (effective 2024-25)
    ('U32A1LDP', 'Logic Development with Programming-II', v_dept_id, v_prog_id, 2, 4, FALSE, 'MAJOR', 2, 2, 2, 4, TRUE,  50, 50, 100, '2024-25', 'Sem II 2024 batch PDF'),
    ('U32A2AWP', 'Advance Web Programming',               v_dept_id, v_prog_id, 2, 4, FALSE, 'MAJOR', 2, 2, 2, 4, TRUE,  50, 50, 100, '2024-25', 'Sem II 2024 batch PDF'),
    ('U32B3SE',  'Software Engineering',                  v_dept_id, v_prog_id, 2, 4, TRUE,  'MINOR', 4, 0, 4, 0, FALSE, 50, 50, 100, '2024-25', 'Sem II 2024 batch PDF'),
    ('U32B3SAD', 'Software Analysis and Design',          v_dept_id, v_prog_id, 2, 4, TRUE,  'MINOR', 4, 0, 4, 0, FALSE, 50, 50, 100, '2024-25', 'Sem II 2024 batch PDF'),
    ('U32C4DA',  'Data Analytics-II',                     v_dept_id, v_prog_id, 2, 4, FALSE, 'IDC',   2, 2, 2, 4, TRUE,  50, 50, 100, '2024-25', 'Sem II 2024 batch PDF'),
    ('U32D5EWS', 'Effective Writing Skills',              v_dept_id, v_prog_id, 2, 2, FALSE, 'AEC',   2, 0, 2, 0, FALSE, 25, 25, 50,  '2024-25', 'Sem II 2024 batch PDF'),
    ('U32E6SEP', 'Startup and Entrepreneurship',          v_dept_id, v_prog_id, 2, 2, FALSE, 'VAC',   2, 0, 2, 0, FALSE, 25, 25, 50,  '2024-25', 'Sem II 2024 batch PDF'),
    ('U32F7SS',  'Soft Skill',                            v_dept_id, v_prog_id, 2, 2, FALSE, 'SEC',   2, 0, 2, 0, FALSE, 25, 25, 50,  '2024-25', 'Sem II 2024 batch PDF'),

    -- Batch June 2024 · Sem 3 (effective 2025-26)
    ('U33A1OOP', 'Object Oriented Concepts and Programming',       v_dept_id, v_prog_id, 3, 4, FALSE, 'MAJOR', 2, 2, 2, 4, TRUE,  50, 50, 100, '2024-25', 'Sem III 2024 batch PDF'),
    ('U33A2DFS', 'Data and File Structure',                        v_dept_id, v_prog_id, 3, 4, FALSE, 'MAJOR', 2, 2, 2, 4, TRUE,  50, 50, 100, '2024-25', 'Sem III 2024 batch PDF'),
    ('U33A3DBM', 'Database Management System',                     v_dept_id, v_prog_id, 3, 4, FALSE, 'MAJOR', 2, 2, 2, 4, TRUE,  50, 50, 100, '2024-25', 'Sem III 2024 batch PDF'),
    ('U33C4DMS', 'Discrete Mathematics and Statistical Computation', v_dept_id, v_prog_id, 3, 4, FALSE, 'IDC', 4, 0, 4, 0, FALSE, 50, 50, 100, '2024-25', 'Sem III 2024 batch PDF'),
    ('U33D5EES', 'Employability Enhancement Skills',               v_dept_id, v_prog_id, 3, 2, FALSE, 'AEC',   2, 0, 2, 0, FALSE, 25, 25, 50,  '2024-25', 'Sem III 2024 batch PDF'),
    ('U33E6SM',  'System Maintenance',                             v_dept_id, v_prog_id, 3, 2, FALSE, 'SEC',   2, 0, 2, 0, FALSE, 25, 25, 50,  '2024-25', 'Sem III 2024 batch PDF'),
    ('U33F7LBG', 'Management Lessons from Bhagavad Gita',          v_dept_id, v_prog_id, 3, 2, FALSE, 'IKS',   2, 0, 2, 0, FALSE, 25, 25, 50,  '2024-25', 'Sem III 2024 batch PDF')
  ON CONFLICT (program_id, admission_batch, code) DO UPDATE
    SET name = EXCLUDED.name,
        department_id = EXCLUDED.department_id,
        semester = EXCLUDED.semester,
        credits = EXCLUDED.credits,
        is_elective = EXCLUDED.is_elective,
        course_type = EXCLUDED.course_type,
        lecture_credits = EXCLUDED.lecture_credits,
        practical_credits = EXCLUDED.practical_credits,
        lecture_hours = EXCLUDED.lecture_hours,
        practical_hours = EXCLUDED.practical_hours,
        has_practical = EXCLUDED.has_practical,
        ce_max = EXCLUDED.ce_max,
        see_max = EXCLUDED.see_max,
        total_marks = EXCLUDED.total_marks,
        source_document = EXCLUDED.source_document,
        updated_at = NOW();
END $$;
