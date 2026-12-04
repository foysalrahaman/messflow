-- ============================================================================
-- MESSFLOW Migration 0012: Explicit Schema, Table, Sequence & Function Grants
-- Ensures the `authenticated` role has SQL-level privileges so RLS policies
-- and SECURITY DEFINER RPCs execute cleanly on fresh Supabase projects.
-- ============================================================================

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
