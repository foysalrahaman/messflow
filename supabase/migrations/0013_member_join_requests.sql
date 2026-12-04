-- ============================================================================
-- MESSFLOW Migration 0013: Self-Service Registration & Admin Approval Requests
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.member_join_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID,
  display_name TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  target_member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES public.members(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_member_join_requests_status
  ON public.member_join_requests (status, created_at DESC);

ALTER TABLE public.member_join_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS read_member_join_requests ON public.member_join_requests;
CREATE POLICY read_member_join_requests ON public.member_join_requests
  FOR SELECT TO authenticated
  USING (public.is_admin() OR auth_user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_join_requests TO authenticated;

-- 1. Submit (or update) a pending join request after registration
CREATE OR REPLACE FUNCTION public.rpc_submit_join_request(
  p_display_name TEXT,
  p_full_name TEXT,
  p_email TEXT,
  p_phone TEXT DEFAULT NULL
)
RETURNS public.member_join_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT;
  v_display TEXT;
  v_full TEXT;
  v_phone TEXT;
  v_uid UUID;
  v_existing_member public.members;
  v_req public.member_join_requests;
BEGIN
  v_email := lower(trim(COALESCE(p_email, '')));
  v_display := trim(COALESCE(p_display_name, ''));
  v_full := trim(COALESCE(p_full_name, ''));
  v_phone := NULLIF(trim(COALESCE(p_phone, '')), '');

  IF v_email = '' THEN
    RAISE EXCEPTION 'Email address is required.';
  END IF;
  IF length(v_display) < 2 THEN
    RAISE EXCEPTION 'Nickname / Display name must be at least 2 characters.';
  END IF;
  IF length(v_full) < 2 THEN
    RAISE EXCEPTION 'Full name must be at least 2 characters.';
  END IF;

  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    SELECT id INTO v_uid
    FROM auth.users
    WHERE lower(email) = v_email
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  SELECT * INTO v_existing_member
  FROM public.members
  WHERE (v_uid IS NOT NULL AND auth_user_id = v_uid)
     OR (lower(email) = v_email AND auth_user_id IS NOT NULL)
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'This email is already linked to an active mess member.';
  END IF;

  SELECT * INTO v_req
  FROM public.member_join_requests
  WHERE lower(email) = v_email
    AND status = 'pending'
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.member_join_requests
    SET display_name = v_display,
        full_name = v_full,
        phone = v_phone,
        auth_user_id = COALESCE(v_uid, auth_user_id)
    WHERE id = v_req.id
    RETURNING * INTO v_req;
    RETURN v_req;
  END IF;

  INSERT INTO public.member_join_requests (
    auth_user_id, display_name, full_name, email, phone, status
  )
  VALUES (
    v_uid, v_display, v_full, v_email, v_phone, 'pending'
  )
  RETURNING * INTO v_req;

  RETURN v_req;
END;
$$;

-- 2. Get the currently signed-in user's latest join request (if unlinked)
CREATE OR REPLACE FUNCTION public.rpc_get_my_join_request()
RETURNS public.member_join_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_email TEXT;
  v_req public.member_join_requests;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  SELECT * INTO v_req
  FROM public.member_join_requests
  WHERE auth_user_id = v_uid
     OR (v_email IS NOT NULL AND lower(email) = lower(v_email))
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN v_req;
END;
$$;

-- 3. Admin approves a pending join request (link existing member or create new)
CREATE OR REPLACE FUNCTION public.rpc_approve_join_request(
  p_request_id UUID,
  p_target_member_id UUID DEFAULT NULL
)
RETURNS public.members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_req public.member_join_requests;
  v_uid UUID;
  v_member public.members;
  v_candidate_name TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only an admin can approve member requests.';
  END IF;

  v_admin_id := public.current_member_id();

  SELECT * INTO v_req
  FROM public.member_join_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Join request not found.';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Join request has already been processed (%).', v_req.status;
  END IF;

  v_uid := v_req.auth_user_id;
  IF v_uid IS NULL THEN
    SELECT id INTO v_uid
    FROM auth.users
    WHERE lower(email) = lower(v_req.email)
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  IF p_target_member_id IS NOT NULL THEN
    UPDATE public.members
    SET full_name = v_req.full_name,
        email = v_req.email,
        phone = COALESCE(v_req.phone, phone),
        auth_user_id = COALESCE(v_uid, auth_user_id),
        is_active = true
    WHERE id = p_target_member_id
    RETURNING * INTO v_member;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected target member not found.';
    END IF;
  ELSE
    v_candidate_name := v_req.display_name;
    IF EXISTS (
      SELECT 1 FROM public.members WHERE lower(display_name) = lower(v_candidate_name)
    ) THEN
      v_candidate_name := v_req.display_name || ' (' || left(v_req.id::TEXT, 4) || ')';
    END IF;

    INSERT INTO public.members (
      auth_user_id, display_name, full_name, email, phone, role, is_active, joined_on
    )
    VALUES (
      v_uid, v_candidate_name, v_req.full_name, v_req.email, v_req.phone, 'member', true, CURRENT_DATE
    )
    RETURNING * INTO v_member;
  END IF;

  UPDATE public.member_join_requests
  SET status = 'approved',
      target_member_id = v_member.id,
      reviewed_by = v_admin_id,
      reviewed_at = now()
  WHERE id = v_req.id;

  INSERT INTO public.mess_notices (
    title, body, target_member_id, created_by, read_by_member_ids, replies
  )
  VALUES (
    'Approved a new member',
    v_member.display_name || ' (' || v_req.email || ') has been approved and added to the mess.',
    NULL,
    v_admin_id,
    '[]'::jsonb,
    '[]'::jsonb
  );

  RETURN v_member;
END;
$$;

-- 4. Admin rejects a pending join request
CREATE OR REPLACE FUNCTION public.rpc_reject_join_request(
  p_request_id UUID
)
RETURNS public.member_join_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_req public.member_join_requests;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only an admin can reject member requests.';
  END IF;

  v_admin_id := public.current_member_id();

  UPDATE public.member_join_requests
  SET status = 'rejected',
      reviewed_by = v_admin_id,
      reviewed_at = now()
  WHERE id = p_request_id
    AND status = 'pending'
  RETURNING * INTO v_req;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending join request not found.';
  END IF;

  RETURN v_req;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_submit_join_request(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_my_join_request() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_approve_join_request(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reject_join_request(UUID) TO authenticated;
