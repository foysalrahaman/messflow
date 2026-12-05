-- ============================================================================
-- MESSFLOW Migration 0018: Member Self-Service Profile (Name, Phone, Room, Avatar)
-- ============================================================================

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS room_number TEXT,
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

CREATE OR REPLACE FUNCTION public.rpc_update_my_profile(
  p_display_name TEXT,
  p_full_name TEXT,
  p_phone TEXT DEFAULT NULL,
  p_room_number TEXT DEFAULT NULL,
  p_avatar_url TEXT DEFAULT NULL
)
RETURNS public.members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_display TEXT;
  v_full TEXT;
  v_member public.members;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  v_display := trim(COALESCE(p_display_name, ''));
  v_full := trim(COALESCE(p_full_name, ''));

  IF length(v_display) < 2 THEN
    RAISE EXCEPTION 'Display name must be at least 2 characters.';
  END IF;
  IF length(v_full) < 2 THEN
    RAISE EXCEPTION 'Full name must be at least 2 characters.';
  END IF;
  IF p_avatar_url IS NOT NULL AND length(p_avatar_url) > 1500000 THEN
    RAISE EXCEPTION 'Profile picture must be 1 MB or smaller.';
  END IF;

  UPDATE public.members
  SET display_name = v_display,
      full_name = v_full,
      phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
      room_number = NULLIF(trim(COALESCE(p_room_number, '')), ''),
      avatar_url = NULLIF(trim(COALESCE(p_avatar_url, '')), ''),
      updated_at = now()
  WHERE auth_user_id = v_uid
  RETURNING * INTO v_member;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member profile not found.';
  END IF;

  RETURN v_member;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_update_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
