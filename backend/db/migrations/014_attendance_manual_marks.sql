-- 014_attendance_manual_marks.sql
-- Remove guessed attendance slab breakpoints; attendance mark (0-5) is entered directly by faculty
-- alongside the student's attendance % reference. Optional slabs can still be configured later.

UPDATE assessment_components
SET owner_scope = 'lecture',
    rule_config = '{"slabs":[]}'::jsonb,
    updated_at = NOW()
WHERE component_key = 'attendance';
