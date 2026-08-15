-- Conditional accept residuals: R1–R4 (+ R5 pending expiry, R6 max-6 lock)

-- ---------------------------------------------------------------------------
-- R1: Block delete of verified proof (storage + media rows)
-- ---------------------------------------------------------------------------

create or replace function public.activity_is_verified(p_activity_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select a.verified from public.activities a where a.id = p_activity_id),
    false
  );
$$;

-- No BEFORE DELETE trigger: security-definer group teardown cascades must succeed.
-- Client deletes of verified media blocked by RLS; storage policy blocks object delete.

drop trigger if exists trg_protect_activity_media_delete on public.activity_media;
drop function if exists public.protect_activity_media_delete();

drop policy if exists activity_media_delete on public.activity_media;
create policy activity_media_delete on public.activity_media for delete to authenticated
  using (
    public.account_is_active()
    and exists (
      select 1 from public.activities a
      where a.id = activity_id
        and (
          -- Group owner / teardown path
          public.is_group_owner(a.group_id)
          -- Author may delete only unverified drafts
          or (a.user_id = auth.uid() and a.verified = false)
        )
    )
  );

grant delete on public.activity_media to authenticated;

-- Verified: authors cannot strip proof; group owner may delete (group teardown)
drop policy if exists activities_delete on public.activities;
create policy activities_delete on public.activities for delete to authenticated
  using (
    public.account_is_active()
    and (
      public.is_group_owner(group_id)
      or (user_id = auth.uid() and verified = false)
    )
  );

drop policy if exists activity_proofs_delete on storage.objects;
create policy activity_proofs_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'activity-proofs'
    and public.account_is_active()
    and auth.uid()::text = (storage.foldername(name))[2]
    and not public.activity_is_verified((storage.foldername(name))[3]::uuid)
  );

-- ---------------------------------------------------------------------------
-- R2: Soft-deleted JWT cannot write
-- ---------------------------------------------------------------------------

drop policy if exists activities_update on public.activities;
create policy activities_update on public.activities for update to authenticated
  using (user_id = auth.uid() and public.account_is_active())
  with check (user_id = auth.uid() and public.account_is_active());

drop policy if exists activities_insert on public.activities;
create policy activities_insert on public.activities for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.account_is_active()
    and public.is_active_member(group_id)
  );

drop policy if exists push_tokens_all on public.push_tokens;
create policy push_tokens_select on public.push_tokens for select to authenticated
  using (user_id = auth.uid() and public.account_is_active());
create policy push_tokens_insert on public.push_tokens for insert to authenticated
  with check (user_id = auth.uid() and public.account_is_active());
create policy push_tokens_update on public.push_tokens for update to authenticated
  using (user_id = auth.uid() and public.account_is_active())
  with check (user_id = auth.uid() and public.account_is_active());
create policy push_tokens_delete on public.push_tokens for delete to authenticated
  using (user_id = auth.uid() and public.account_is_active());

drop policy if exists inbox_update on public.inbox_items;
create policy inbox_update on public.inbox_items for update to authenticated
  using (user_id = auth.uid() and public.account_is_active())
  with check (user_id = auth.uid() and public.account_is_active());

drop policy if exists inbox_select on public.inbox_items;
create policy inbox_select on public.inbox_items for select to authenticated
  using (user_id = auth.uid() and public.account_is_active());

-- ---------------------------------------------------------------------------
-- R5: Expire pending join requests when invite expires
-- ---------------------------------------------------------------------------

create or replace function public.expire_stale_join_requests()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n int;
begin
  with expired as (
    update public.join_requests jr
    set status = 'denied', resolved_at = now()
    from public.invites i
    where jr.invite_id = i.id
      and jr.status = 'pending'
      and i.expires_at < now()
    returning jr.id
  )
  select count(*)::int into v_n from expired;
  return coalesce(v_n, 0);
end;
$$;

grant execute on function public.expire_stale_join_requests() to authenticated;

-- ---------------------------------------------------------------------------
-- R3 + R6: Approve fail-closed on max_uses; advisory lock for max-6
-- ---------------------------------------------------------------------------

create or replace function public.resolve_join_request(
  p_request_id uuid,
  p_approve boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.join_requests;
  v_invite public.invites;
  v_count int;
  v_updated int;
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;

  perform public.expire_stale_join_requests();

  select * into v_req from public.join_requests where id = p_request_id for update;
  if not found then
    raise exception 'Request not found';
  end if;

  if not public.is_active_member(v_req.group_id, v_uid) then
    raise exception 'Not a group member';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Request already resolved';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_req.group_id::text, 0));

  if p_approve then
    if v_req.invite_id is not null then
      select * into v_invite
      from public.invites
      where id = v_req.invite_id
      for update;

      if not found then
        update public.join_requests
        set status = 'denied', resolved_by = v_uid, resolved_at = now()
        where id = v_req.id;
        raise exception 'Invite no longer exists';
      end if;

      if v_invite.expires_at < now() then
        update public.join_requests
        set status = 'denied', resolved_by = v_uid, resolved_at = now()
        where id = v_req.id;
        raise exception 'Invite expired';
      end if;

      if v_invite.use_count >= v_invite.max_uses then
        update public.join_requests
        set status = 'denied', resolved_by = v_uid, resolved_at = now()
        where id = v_req.id;
        raise exception 'Invite has no uses left';
      end if;
    end if;

    v_count := public.active_member_count(v_req.group_id);
    if v_count >= 6 then
      raise exception 'Group is full (max 6)';
    end if;

    -- R3: increment first; 0 rows → fail before membership insert
    if v_req.invite_id is not null then
      update public.invites
      set use_count = use_count + 1
      where id = v_req.invite_id
        and use_count < max_uses
        and expires_at >= now();

      get diagnostics v_updated = row_count;
      if v_updated = 0 then
        update public.join_requests
        set status = 'denied', resolved_by = v_uid, resolved_at = now()
        where id = v_req.id;
        raise exception 'Invite has no uses left';
      end if;
    end if;

    update public.join_requests
    set status = 'approved', resolved_by = v_uid, resolved_at = now()
    where id = v_req.id;

    insert into public.group_members (group_id, user_id, role, status)
    values (v_req.group_id, v_req.user_id, 'member', 'active')
    on conflict (group_id, user_id) do update
      set status = 'active', joined_at = now();

    insert into public.streaks (user_id, group_id)
    values (v_req.user_id, v_req.group_id)
    on conflict do nothing;

    insert into public.share_settings (user_id, group_id, field_key, visibility)
    values
      (v_req.user_id, v_req.group_id, 'mood', 'private'),
      (v_req.user_id, v_req.group_id, 'cycle', 'private')
    on conflict do nothing;

    insert into public.inbox_items (user_id, kind, title, body, group_id, related_id)
    values (v_req.user_id, 'invite', 'Request approved', 'You were approved to join a group.', v_req.group_id, v_req.id);

    return jsonb_build_object('status', 'approved', 'group_id', v_req.group_id);
  end if;

  update public.join_requests
  set status = 'denied', resolved_by = v_uid, resolved_at = now()
  where id = v_req.id;

  insert into public.inbox_items (user_id, kind, title, body, group_id, related_id)
  values (v_req.user_id, 'invite', 'Request denied', 'Your join request was denied.', v_req.group_id, v_req.id);

  return jsonb_build_object('status', 'denied', 'group_id', v_req.group_id);
end;
$$;

create or replace function public.redeem_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.invites;
  v_req public.join_requests;
  v_count int;
  v_pending int;
  v_updated int;
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;

  perform public.expire_stale_join_requests();

  select * into v_invite
  from public.invites
  where code = upper(trim(p_code))
  for update;

  if not found then
    raise exception 'Invite not found';
  end if;

  if v_invite.expires_at < now() then
    raise exception 'Invite expired';
  end if;

  if public.is_active_member(v_invite.group_id, v_uid) then
    return jsonb_build_object('status', 'already_member', 'group_id', v_invite.group_id);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_invite.group_id::text, 0));

  v_count := public.active_member_count(v_invite.group_id);
  if v_count >= 6 then
    raise exception 'Group is full (max 6)';
  end if;

  select count(*)::int into v_pending
  from public.join_requests
  where invite_id = v_invite.id and status = 'pending';

  if v_invite.use_count + v_pending >= v_invite.max_uses then
    raise exception 'Invite has no uses left';
  end if;

  if v_invite.open_invite then
    update public.invites
    set use_count = use_count + 1
    where id = v_invite.id
      and use_count < max_uses;

    get diagnostics v_updated = row_count;
    if v_updated = 0 then
      raise exception 'Invite has no uses left';
    end if;

    if public.active_member_count(v_invite.group_id) >= 6 then
      update public.invites
      set use_count = greatest(use_count - 1, 0)
      where id = v_invite.id;
      raise exception 'Group is full (max 6)';
    end if;

    insert into public.group_members (group_id, user_id, role, status)
    values (v_invite.group_id, v_uid, 'member', 'active')
    on conflict (group_id, user_id) do update
      set status = 'active', role = excluded.role, joined_at = now();

    insert into public.streaks (user_id, group_id)
    values (v_uid, v_invite.group_id)
    on conflict do nothing;

    insert into public.share_settings (user_id, group_id, field_key, visibility)
    values
      (v_uid, v_invite.group_id, 'mood', 'private'),
      (v_uid, v_invite.group_id, 'cycle', 'private')
    on conflict do nothing;

    return jsonb_build_object('status', 'joined', 'group_id', v_invite.group_id);
  end if;

  insert into public.join_requests (invite_id, group_id, user_id, status)
  values (v_invite.id, v_invite.group_id, v_uid, 'pending')
  on conflict do nothing
  returning * into v_req;

  if v_req.id is null then
    select * into v_req
    from public.join_requests
    where group_id = v_invite.group_id and user_id = v_uid and status = 'pending';
  end if;

  insert into public.inbox_items (user_id, kind, title, body, group_id, related_id)
  select gm.user_id, 'invite', 'Join request', 'Someone requested to join your group.', v_invite.group_id, v_req.id
  from public.group_members gm
  where gm.group_id = v_invite.group_id and gm.status = 'active';

  return jsonb_build_object('status', 'pending', 'group_id', v_invite.group_id, 'request_id', v_req.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- R4: purge listing — service_role only (Edge cron)
-- ---------------------------------------------------------------------------

revoke all on function public.list_accounts_pending_purge(int) from public;
revoke all on function public.list_accounts_pending_purge(int) from authenticated;
revoke all on function public.list_accounts_pending_purge(int) from anon;
grant execute on function public.list_accounts_pending_purge(int) to service_role;

grant execute on function public.activity_is_verified(uuid) to authenticated;
