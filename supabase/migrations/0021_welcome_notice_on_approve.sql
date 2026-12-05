-- ============================================================================
-- MESSFLOW Migration 0021: Separate Welcome Notice for New Member + Join Announcement
-- ============================================================================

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

  -- 1. Personal welcome notice directly to the newly approved member
  INSERT INTO public.mess_notices (
    title, body, target_member_id, created_by, read_by_member_ids, replies
  )
  VALUES (
    'Welcome to the Mess! 🎉',
    'আমাদের মেসে আপনাকে স্বাগতম, ' || v_member.display_name || '! Welcome to our mess.',
    v_member.id,
    v_admin_id,
    '[]'::jsonb,
    '[]'::jsonb
  );

  -- 2. Announcement to all mess members
  INSERT INTO public.mess_notices (
    title, body, target_member_id, created_by, read_by_member_ids, replies
  )
  VALUES (
    'New Member Joined: ' || v_member.display_name,
    v_member.display_name || ' (' || v_req.email || ') has been approved and added to the mess.',
    NULL,
    v_admin_id,
    '[]'::jsonb,
    '[]'::jsonb
  );

  RETURN v_member;
END;
$$;
