-- ============================================================================
-- Migration 0022: Custom member display order across the entire application
-- ============================================================================

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      ORDER BY (role = 'admin') DESC, display_name ASC
    ) AS rn
  FROM public.members
)
UPDATE public.members m
SET sort_order = r.rn
FROM ranked r
WHERE m.id = r.id
  AND m.sort_order = 0;

CREATE OR REPLACE FUNCTION public.rpc_reorder_members(
  p_member_ids UUID[],
  p_actor_member_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_role TEXT;
  v_idx INTEGER;
BEGIN
  SELECT role INTO v_actor_role
  FROM public.members
  WHERE id = p_actor_member_id AND is_active = TRUE;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only active admins or managers can reorder members.';
  END IF;

  IF p_member_ids IS NULL OR array_length(p_member_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  FOR v_idx IN 1..array_length(p_member_ids, 1) LOOP
    UPDATE public.members
    SET sort_order = v_idx,
        updated_at = now()
    WHERE id = p_member_ids[v_idx];
  END LOOP;
END;
$$;
