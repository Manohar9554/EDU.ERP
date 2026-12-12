-- 016_prune_u33e6sm_orphans.sql
-- Remove the two orphaned practical-profile component rows (journal, practical)
-- left on theory-50 subject U33E6SM (id 3 and 4). Deletes nothing else.

DELETE FROM student_subject_component_marks
WHERE id IN (3, 4)
  AND subject_id IN (SELECT id FROM subjects WHERE code = 'U33E6SM')
  AND component_key IN ('journal', 'practical');
