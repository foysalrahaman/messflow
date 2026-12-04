-- ============================================================================
-- MESSFLOW Migration 0003: Idempotent Initial Seed Data
-- Never removes, renames, or replaces existing members on re-runs.
-- ============================================================================

-- 1. Singleton Settings
INSERT INTO public.mess_settings (id, mess_name)
VALUES (1, 'MESSFLOW')
ON CONFLICT (id) DO NOTHING;

-- 2. Four Required Initial Apartment Members
-- Sabbir starts as initial admin so the mess can be administered immediately upon linking.
INSERT INTO public.members (display_name, full_name, role, is_active, joined_on)
VALUES
  ('Sabbir', 'Sabbir', 'admin', true, CURRENT_DATE),
  ('Niyam', 'Niyam', 'member', true, CURRENT_DATE),
  ('Mariful', 'Mariful', 'member', true, CURRENT_DATE),
  ('Arafat', 'Arafat', 'member', true, CURRENT_DATE)
ON CONFLICT (display_name) DO NOTHING;

-- 3. Ensure current calendar month exists as open
SELECT public.ensure_accounting_month(
  EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER,
  EXTRACT(MONTH FROM CURRENT_DATE)::INTEGER
);
