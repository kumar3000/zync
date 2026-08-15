-- Builder polish: owner invite lock, delete_group + storage GC, vibe, soft-miss

-- ---------------------------------------------------------------------------
-- Avatars bucket (profile photos; not used for verified activity proof)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  false,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists avatars_select on storage.objects;
create policy avatars_select on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars');

drop policy if exists avatars_insert on storage.objects;
create policy avatars_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists avatars_update on storage.objects;
create policy avatars_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  )
  with check (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- ---------------------------------------------------------------------------
-- Storage GC for a group prefix (activity-proofs/{group_id}/...)
-- ---------------------------------------------------------------------------

create or replace function public.purge_group_storage(p_group_id uuid)
returns int
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_deleted int;
begin
  delete from storage.objects
  where bucket_id = 'activity-proofs'
    and name like p_group_id::text || '/%';
  get diagnostics v_deleted = row_count;
  return coalesce(v_deleted, 0);
end;
$$;

-- ---------------------------------------------------------------------------
-- create_invite: any member may create; only owner may set open_invite
-- ---------------------------------------------------------------------------

create or replace function public.create_invite(
  p_group_id uuid,
  p_open_invite boolean default null,
  p_max_uses int default 5
)
returns public.invites
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.invites;
  v_uid uuid := auth.uid();
  v_code text;
  v_open boolean;
  v_uses int := least(greatest(coalesce(p_max_uses, 5), 1), 5);
  v_default boolean;
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;
  if not public.is_active_member(p_group_id, v_uid) then
    raise exception 'Not a group member';
  end if;

  select open_invite_default into v_default
  from public.groups where id = p_group_id;

  if p_open_invite is null then
    v_open := coalesce(v_default, false);
  elsif public.is_group_owner(p_group_id, v_uid) then
    v_open := p_open_invite;
  else
    -- Members cannot override invite settings; always use group default
    v_open := coalesce(v_default, false);
  end if;

  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.invites (group_id, code, created_by, max_uses, expires_at, open_invite)
  values (p_group_id, v_code, v_uid, v_uses, now() + interval '48 hours', v_open)
  returning * into v_invite;

  return v_invite;
end;
$$;

-- ---------------------------------------------------------------------------
-- leave_group: purge storage when last member deletes group
-- ---------------------------------------------------------------------------

create or replace function public.leave_group(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_member public.group_members;
  v_remaining int;
  v_new_owner uuid;
  v_purged int := 0;
begin
  select * into v_member
  from public.group_members
  where group_id = p_group_id and user_id = v_uid and status = 'active'
  for update;

  if not found then
    raise exception 'Not an active member';
  end if;

  update public.group_members
  set status = 'left'
  where id = v_member.id;

  select count(*)::int into v_remaining
  from public.group_members
  where group_id = p_group_id and status = 'active';

  if v_remaining = 0 then
    v_purged := public.purge_group_storage(p_group_id);
    delete from public.groups where id = p_group_id;
    return jsonb_build_object('status', 'group_deleted', 'storage_purged', v_purged);
  end if;

  if v_member.role = 'owner' then
    select user_id into v_new_owner
    from public.group_members
    where group_id = p_group_id and status = 'active'
    order by joined_at asc, user_id asc
    limit 1;

    update public.group_members
    set role = 'owner'
    where group_id = p_group_id and user_id = v_new_owner;

    update public.group_members
    set role = 'member'
    where group_id = p_group_id and user_id = v_uid;

    update public.groups
    set owner_id = v_new_owner
    where id = p_group_id;
  end if;

  return jsonb_build_object('status', 'left', 'new_owner_id', v_new_owner);
end;
$$;

-- ---------------------------------------------------------------------------
-- Owner-only delete_group (multi-member hard delete + storage GC)
-- ---------------------------------------------------------------------------

create or replace function public.delete_group(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_purged int;
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;
  if not public.is_group_owner(p_group_id, v_uid) then
    raise exception 'Only owner can delete group';
  end if;

  v_purged := public.purge_group_storage(p_group_id);
  delete from public.groups where id = p_group_id;

  return jsonb_build_object('status', 'deleted', 'storage_purged', v_purged);
end;
$$;

grant execute on function public.delete_group(uuid) to authenticated;
-- purge_group_storage is called only from security-definer leave/delete; not granted to clients

-- ---------------------------------------------------------------------------
-- Group vibe: aggregate of shared moods for a local calendar day
-- ---------------------------------------------------------------------------

create or replace function public.group_vibe(
  p_group_id uuid,
  p_entry_date date default (timezone('UTC', now()))::date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_avg numeric;
  v_count int;
begin
  if not public.is_active_member(p_group_id) then
    raise exception 'Not a group member';
  end if;

  select
    avg(m.mood_score)::numeric(10, 2),
    count(*)::int
  into v_avg, v_count
  from public.mood_entries m
  where m.group_id = p_group_id
    and m.visibility = 'group'
    and m.entry_date = p_entry_date;

  return jsonb_build_object(
    'entry_date', p_entry_date,
    'shared_count', coalesce(v_count, 0),
    'average_score', v_avg
  );
end;
$$;

grant execute on function public.group_vibe(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- goals_snapshot: soft-miss mark for previous week
-- ---------------------------------------------------------------------------

create or replace function public.goals_snapshot(p_group_id uuid, p_user_id uuid default auth.uid())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_streak public.streaks;
  v_count int;
  v_target int;
  v_tz text;
  v_week date;
  v_prev date;
  v_prev_count int;
  v_soft_miss boolean := false;
begin
  if not public.is_active_member(p_group_id, coalesce(p_user_id, auth.uid())) then
    raise exception 'Not a group member';
  end if;

  v_streak := public.recompute_streak(p_group_id, p_user_id);
  v_count := public.verified_count_this_week(p_group_id, p_user_id);
  select weekly_target, timezone into v_target, v_tz from public.groups where id = p_group_id;
  v_week := public.group_week_start(p_group_id);
  v_prev := v_week - 7;

  select count(*)::int into v_prev_count
  from public.activities a
  where a.group_id = p_group_id
    and a.user_id = coalesce(p_user_id, auth.uid())
    and a.verified = true
    and (timezone(coalesce(v_tz, 'UTC'), a.created_at))::date >= v_prev
    and (timezone(coalesce(v_tz, 'UTC'), a.created_at))::date < v_week;

  -- Soft miss: previous week below target (recap surface)
  v_soft_miss := coalesce(v_prev_count, 0) < coalesce(v_target, 3);

  return jsonb_build_object(
    'verified_count', v_count,
    'weekly_target', v_target,
    'streak', to_jsonb(v_streak),
    'previous_week_start', v_prev,
    'previous_week_count', coalesce(v_prev_count, 0),
    'soft_miss', v_soft_miss
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Helper: active member ids excluding caller (for push fan-out)
-- ---------------------------------------------------------------------------

create or replace function public.active_member_ids(
  p_group_id uuid,
  p_exclude uuid default auth.uid()
)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(gm.user_id), '{}'::uuid[])
  from public.group_members gm
  where gm.group_id = p_group_id
    and gm.status = 'active'
    and (p_exclude is null or gm.user_id <> p_exclude);
$$;

grant execute on function public.active_member_ids(uuid, uuid) to authenticated;

-- resolve_join_request: include user_id for push fan-out on approve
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
  v_count int;
  v_invite public.invites;
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;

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

  if p_approve then
    v_count := public.active_member_count(v_req.group_id);
    if v_count >= 6 then
      raise exception 'Group is full (max 6)';
    end if;

    if v_req.invite_id is not null then
      select * into v_invite from public.invites where id = v_req.invite_id for update;
      if found then
        if v_invite.use_count >= v_invite.max_uses then
          raise exception 'Invite has no uses left';
        end if;
        if v_invite.expires_at < now() then
          raise exception 'Invite expired';
        end if;
        update public.invites set use_count = use_count + 1 where id = v_invite.id;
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

    return jsonb_build_object(
      'status', 'approved',
      'group_id', v_req.group_id,
      'user_id', v_req.user_id
    );
  end if;

  update public.join_requests
  set status = 'denied', resolved_by = v_uid, resolved_at = now()
  where id = v_req.id;

  insert into public.inbox_items (user_id, kind, title, body, group_id, related_id)
  values (v_req.user_id, 'invite', 'Request denied', 'Your join request was denied.', v_req.group_id, v_req.id);

  return jsonb_build_object(
    'status', 'denied',
    'group_id', v_req.group_id,
    'user_id', v_req.user_id
  );
end;
$$;
