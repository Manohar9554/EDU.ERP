-- 019_even_term_divisions.sql
-- Seed BCA Semester 2 divisions (II-A, II-B) so Even-term faculty assignments have
-- target divisions alongside existing Odd-term divisions (I-A, I-B, III-A, III-B, V-A).
-- Does not move any existing student or division.

DO $$
DECLARE
  v_bca_id INT;
  v_ay_id INT;
BEGIN
  SELECT id INTO v_bca_id FROM programs WHERE code = 'BCA' LIMIT 1;
  SELECT id INTO v_ay_id FROM academic_years WHERE is_active = TRUE ORDER BY id LIMIT 1;

  IF v_bca_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO divisions (program_id, academic_year_id, semester, name, stream)
  VALUES
    (v_bca_id, v_ay_id, 2, 'II-A', 'Core'),
    (v_bca_id, v_ay_id, 2, 'II-B', 'Core')
  ON CONFLICT (program_id, semester, name) DO NOTHING;
END $$;
