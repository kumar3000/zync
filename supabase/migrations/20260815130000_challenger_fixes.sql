-- Challenger fixes: C1–C4, H1–H6 (server-side integrity)
-- Apply after prior migrations.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.account_is_active(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.deleted_at is null
  );
$$;

create or replace function public.activity_accepts_media(p_activity_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.activities a
    where a.id = p_activity_id
      and a.user_id = auth.uid()
      and a.verified = false
      and public.account_is_active(a.user_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- C1: Verified integrity — triggers + hardened finalize
-- ---------------------------------------------------------------------------

create or replace function public.protect_activity_proof_fields()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.verified is true then
      raise exception 'Cannot insert verified=true; use finalize_activity';
    end if;
    new.verified := false;
    new.captured_at := null;
    -- Server clock starts the capture window (client cannot backdate)
    new.log_started_at := now();
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if current_setting('zync.allow_finalize', true) is distinct from 'on' then
      if new.verified is distinct from old.verified
         or new.captured_at is distinct from old.captured_at
         or new.log_started_at is distinct from old.log_started_at then
        raise exception 'verified/captured_at/log_started_at are RPC-only via finalize_activity';
      end if;
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_activity_proof on public.activities;
create trigger trg_protect_activity_proof
  before insert or update on public.activities
  for each row execute function public.protect_activity_proof_fields();

create or replace function public.protect_activity_media_after_verify()
returns trigger
language plpgsql
as $$
declare
  v_verified boolean;
begin
  select verified into v_verified
  from public.activities
  where id = new.activity_id;

  if coalesce(v_verified, false) then
    raise exception 'Cannot add media after activity is verified';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_activity_media on public.activity_media;
create trigger trg_protect_activity_media
  before insert on public.activity_media
  for each row execute function public.protect_activity_media_after_verify();

create or replace function public.finalize_activity(
  p_activity_id uuid,
  p_verified boolean,
  p_captured_at timestamptz default null
)
returns public.activities
language plpgsql
security definer
set search_path = public
as $$
declare
  v_act public.activities;
  v_uid uuid := auth.uid();
  v_ok boolean := false;
  v_window_end timestamptz;
  v_cap_hi timestamptz;
  v_skew interval := interval '5 seconds';
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;

  select * into v_act from public.activities where id = p_activity_id for update;
  if not found or v_act.user_id <> v_uid then
    raise exception 'Activity not found';
  end if;

  if v_act.verified then
    raise exception 'Activity already finalized as verified';
  end if;

  v_window_end := v_act.log_started_at + interval '120 seconds';

  if p_verified then
    -- Window still open at finalize time
    if now() > v_window_end then
      v_ok := false;
    elsif p_captured_at is null then
      v_ok := false;
    elsif p_captured_at < v_act.log_started_at then
      v_ok := false;
    else
      -- captured_at within [log_started_at, least(log_started_at+120s, now()+skew)]
      v_cap_hi := least(v_window_end, now() + v_skew);
      if p_captured_at > v_cap_hi then
        v_ok := false;
      elsif not exists (
        select 1
        from public.activity_media m
        where m.activity_id = p_activity_id
          and m.camera_facing = 'rear'
      ) then
        v_ok := false;
      else
        v_ok := true;
      end if;
    end if;
  end if;

  perform set_config('zync.allow_finalize', 'on', true);

  update public.activities
  set
    verified = v_ok,
    captured_at = case when v_ok then p_captured_at else null end
  where id = p_activity_id
  returning * into v_act;

  perform set_config('zync.allow_finalize', 'off', true);

  if v_ok then
    insert into public.inbox_items (user_id, kind, title, body, group_id, related_id)
    select gm.user_id, 'activity', 'New verified activity', 'A member posted verified proof.', v_act.group_id, v_act.id
    from public.group_members gm
    where gm.group_id = v_act.group_id
      and gm.status = 'active'
      and gm.user_id <> v_uid;
  end if;

  return v_act;
end;
$$;

-- Storage: block inserts/updates once activity verified (path: group/user/activity/file)
drop policy if exists activity_proofs_insert on storage.objects;
create policy activity_proofs_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'activity-proofs'
    and auth.uid()::text = (storage.foldername(name))[2]
    and public.is_active_member((storage.foldername(name))[1]::uuid)
    and public.activity_accepts_media((storage.foldername(name))[3]::uuid)
  );

drop policy if exists activity_proofs_update on storage.objects;
create policy activity_proofs_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'activity-proofs'
    and auth.uid()::text = (storage.foldername(name))[2]
    and public.activity_accepts_media((storage.foldername(name))[3]::uuid)
  )
  with check (
    bucket_id = 'activity-proofs'
    and auth.uid()::text = (storage.foldername(name))[2]
    and public.activity_accepts_media((storage.foldername(name))[3]::uuid)
  );

drop policy if exists activity_media_insert on public.activity_media;
create policy activity_media_insert on public.activity_media for insert to authenticated
  with check (
    exists (
      select 1 from public.activities a
      where a.id = activity_id
        and a.user_id = auth.uid()
        and a.verified = false
    )
  );

-- ---------------------------------------------------------------------------
-- C3 / H1: Health RLS + shared cycle RPC (symptoms never via select *)
-- ---------------------------------------------------------------------------

drop policy if exists mood_insert on public.mood_entries;
drop policy if exists mood_update on public.mood_entries;
create policy mood_insert on public.mood_entries for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.account_is_active()
    and (
      (visibility = 'private' and group_id is null)
      or (visibility = 'group' and group_id is not null and public.is_active_member(group_id))
    )
  );
create policy mood_update on public.mood_entries for update to authenticated
  using (user_id = auth.uid() and public.account_is_active())
  with check (
    user_id = auth.uid()
    and (
      (visibility = 'private' and group_id is null)
      or (visibility = 'group' and group_id is not null and public.is_active_member(group_id))
    )
  );

drop policy if exists cycle_select on public.cycle_events;
drop policy if exists cycle_insert on public.cycle_events;
drop policy if exists cycle_update on public.cycle_events;

-- Owners only on base table (full symptoms)
create policy cycle_select_own on public.cycle_events for select to authenticated
  using (user_id = auth.uid());

create policy cycle_insert on public.cycle_events for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.account_is_active()
    and (
      (visibility = 'private' and group_id is null)
      or (visibility = 'group' and group_id is not null and public.is_active_member(group_id))
    )
  );

create policy cycle_update on public.cycle_events for update to authenticated
  using (user_id = auth.uid() and public.account_is_active())
  with check (
    user_id = auth.uid()
    and (
      (visibility = 'private' and group_id is null)
      or (visibility = 'group' and group_id is not null and public.is_active_member(group_id))
    )
  );

create or replace function public.list_group_cycle_share(p_group_id uuid)
returns table (
  id uuid,
  user_id uuid,
  started_on date,
  ended_on date,
  coarse_status text,
  symptoms text,
  share_low_energy_only boolean,
  visibility text,
  group_id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  display_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_active_member(p_group_id) then
    raise exception 'Not a group member';
  end if;

  return query
  select
    c.id,
    c.user_id,
    c.started_on,
    c.ended_on,
    case
      when c.user_id = auth.uid() then c.coarse_status
      when c.share_low_energy_only then
        case
          when c.coarse_status in ('low_energy', 'period_window') then c.coarse_status
          else 'none'
        end
      else c.coarse_status
    end as coarse_status,
    case when c.user_id = auth.uid() then c.symptoms else null end as symptoms,
    c.share_low_energy_only,
    c.visibility,
    c.group_id,
    c.created_at,
    c.updated_at,
    p.display_name
  from public.cycle_events c
  left join public.profiles p on p.id = c.user_id
  where c.group_id = p_group_id
    and c.visibility = 'group'
  order by c.started_on desc
  limit 30;
end;
$$;

grant execute on function public.list_group_cycle_share(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- C4: Block writes when deleted; soft_delete loop (reliable)
-- ---------------------------------------------------------------------------

create or replace function public.soft_delete_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  r record;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  update public.profiles
  set
    deleted_at = now(),
    display_name = 'Deleted user',
    avatar_url = null,
    onboarding_complete = false
  where id = v_uid;

  for r in
    select group_id
    from public.group_members
    where user_id = v_uid and status = 'active'
  loop
    perform public.leave_group(r.group_id);
  end loop;
end;
$$;

create or replace function public.create_group(
  p_name text,
  p_emoji text default null,
  p_timezone text default 'UTC'
)
returns public.groups
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group public.groups;
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;

  insert into public.groups (name, emoji, owner_id, timezone)
  values (trim(p_name), p_emoji, v_uid, coalesce(nullif(trim(p_timezone), ''), 'UTC'))
  returning * into v_group;

  insert into public.group_members (group_id, user_id, role, status)
  values (v_group.id, v_uid, 'owner', 'active');

  insert into public.streaks (user_id, group_id)
  values (v_uid, v_group.id)
  on conflict do nothing;

  insert into public.share_settings (user_id, group_id, field_key, visibility)
  values
    (v_uid, v_group.id, 'mood', 'private'),
    (v_uid, v_group.id, 'cycle', 'private')
  on conflict do nothing;

  return v_group;
end;
$$;

drop policy if exists activities_insert on public.activities;
create policy activities_insert on public.activities for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.account_is_active()
    and public.is_active_member(group_id)
  );

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() and deleted_at is null)
  with check (id = auth.uid() and deleted_at is null);

-- ---------------------------------------------------------------------------
-- H3: Invite use_count only on successful join / approval
-- ---------------------------------------------------------------------------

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
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;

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

  v_count := public.active_member_count(v_invite.group_id);
  if v_count >= 6 then
    raise exception 'Group is full (max 6)';
  end if;

  select count(*)::int into v_pending
  from public.join_requests
  where invite_id = v_invite.id and status = 'pending';

  -- Capacity: successful uses + outstanding pending cannot exceed max_uses
  if v_invite.use_count + v_pending >= v_invite.max_uses then
    raise exception 'Invite has no uses left';
  end if;

  if v_invite.open_invite then
    update public.invites
    set use_count = use_count + 1
    where id = v_invite.id;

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

  -- Pending path: do NOT increment use_count until approval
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
begin
  if not public.account_is_active(v_uid) then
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

    update public.join_requests
    set status = 'approved', resolved_by = v_uid, resolved_at = now()
    where id = v_req.id;

    -- Count successful join against invite uses
    if v_req.invite_id is not null then
      update public.invites
      set use_count = use_count + 1
      where id = v_req.invite_id
        and use_count < max_uses;
    end if;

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

  -- Deny: no use_count change (never reserved)
  update public.join_requests
  set status = 'denied', resolved_by = v_uid, resolved_at = now()
  where id = v_req.id;

  insert into public.inbox_items (user_id, kind, title, body, group_id, related_id)
  values (v_req.user_id, 'invite', 'Request denied', 'Your join request was denied.', v_req.group_id, v_req.id);

  return jsonb_build_object('status', 'denied', 'group_id', v_req.group_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- H4: Nudge response — recipient only via RPC
-- ---------------------------------------------------------------------------

create or replace function public.respond_to_nudge(p_nudge_id uuid)
returns public.nudges
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_nudge public.nudges;
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;

  select * into v_nudge from public.nudges where id = p_nudge_id for update;
  if not found then
    raise exception 'Nudge not found';
  end if;
  if v_nudge.to_user_id <> v_uid then
    raise exception 'Only recipient can respond';
  end if;
  if v_nudge.response is not null then
    return v_nudge;
  end if;

  update public.nudges
  set response = 'on_it', responded_at = now()
  where id = p_nudge_id
  returning * into v_nudge;

  return v_nudge;
end;
$$;

grant execute on function public.respond_to_nudge(uuid) to authenticated;

drop policy if exists nudges_update on public.nudges;
-- No direct client UPDATE on nudges; use respond_to_nudge RPC

create or replace function public.protect_nudge_response_fields()
returns trigger
language plpgsql
as $$
begin
  if current_setting('zync.allow_nudge_response', true) is distinct from 'on' then
    if new.response is distinct from old.response
       or new.responded_at is distinct from old.responded_at then
      raise exception 'Nudge response is RPC-only via respond_to_nudge';
    end if;
  end if;
  -- Never allow changing routing fields
  if new.from_user_id is distinct from old.from_user_id
     or new.to_user_id is distinct from old.to_user_id
     or new.group_id is distinct from old.group_id then
    raise exception 'Cannot change nudge participants';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_nudge_response on public.nudges;
create trigger trg_protect_nudge_response
  before update on public.nudges
  for each row execute function public.protect_nudge_response_fields();

-- Patch respond_to_nudge to set local config
create or replace function public.respond_to_nudge(p_nudge_id uuid)
returns public.nudges
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_nudge public.nudges;
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;

  select * into v_nudge from public.nudges where id = p_nudge_id for update;
  if not found then
    raise exception 'Nudge not found';
  end if;
  if v_nudge.to_user_id <> v_uid then
    raise exception 'Only recipient can respond';
  end if;
  if v_nudge.response is not null then
    return v_nudge;
  end if;

  perform set_config('zync.allow_nudge_response', 'on', true);
  update public.nudges
  set response = 'on_it', responded_at = now()
  where id = p_nudge_id
  returning * into v_nudge;
  perform set_config('zync.allow_nudge_response', 'off', true);

  return v_nudge;
end;
$$;

-- ---------------------------------------------------------------------------
-- H5 / H6: Verified count in group TZ + streak decay on miss
-- ---------------------------------------------------------------------------

create or replace function public.verified_count_this_week(
  p_group_id uuid,
  p_user_id uuid default auth.uid()
)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_week date;
  v_count int;
begin
  if not public.is_active_member(p_group_id) then
    raise exception 'Not a group member';
  end if;

  v_week := public.group_week_start(p_group_id);
  select count(*)::int into v_count
  from public.activities a
  where a.group_id = p_group_id
    and a.user_id = p_user_id
    and a.verified = true
    and public.group_week_start(p_group_id, a.created_at) = v_week;

  return coalesce(v_count, 0);
end;
$$;

grant execute on function public.verified_count_this_week(uuid, uuid) to authenticated;

create or replace function public.recompute_streak(p_group_id uuid, p_user_id uuid)
returns public.streaks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target int;
  v_week date;
  v_prev date;
  v_count int;
  v_streak public.streaks;
begin
  if not public.is_active_member(p_group_id) then
    raise exception 'Not a group member';
  end if;

  select weekly_target into v_target from public.groups where id = p_group_id;
  v_week := public.group_week_start(p_group_id);
  v_prev := (v_week - 7);

  select count(*)::int into v_count
  from public.activities a
  where a.group_id = p_group_id
    and a.user_id = p_user_id
    and a.verified = true
    and public.group_week_start(p_group_id, a.created_at) = v_week;

  insert into public.streaks (user_id, group_id)
  values (p_user_id, p_group_id)
  on conflict do nothing;

  select * into v_streak from public.streaks where user_id = p_user_id and group_id = p_group_id;

  -- Decay if a closed week was missed (last completed older than previous week)
  if v_streak.last_completed_week_start is null then
    if v_streak.current_streak <> 0 then
      update public.streaks
      set current_streak = 0
      where user_id = p_user_id and group_id = p_group_id
      returning * into v_streak;
    end if;
  elsif v_streak.last_completed_week_start < v_prev then
    update public.streaks
    set current_streak = 0
    where user_id = p_user_id and group_id = p_group_id
    returning * into v_streak;
  end if;

  if v_count >= v_target then
    if v_streak.last_completed_week_start = v_week then
      return v_streak;
    end if;

    if v_streak.last_completed_week_start = v_prev then
      v_streak.current_streak := v_streak.current_streak + 1;
    else
      v_streak.current_streak := 1;
    end if;

    v_streak.longest_streak := greatest(v_streak.longest_streak, v_streak.current_streak);
    v_streak.last_completed_week_start := v_week;

    update public.streaks
    set
      current_streak = v_streak.current_streak,
      longest_streak = v_streak.longest_streak,
      last_completed_week_start = v_streak.last_completed_week_start
    where user_id = p_user_id and group_id = p_group_id
    returning * into v_streak;
  end if;

  return v_streak;
end;
$$;

-- On-read convenience: refresh streak + return count for goals UI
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
begin
  v_streak := public.recompute_streak(p_group_id, p_user_id);
  v_count := public.verified_count_this_week(p_group_id, p_user_id);
  select weekly_target into v_target from public.groups where id = p_group_id;
  return jsonb_build_object(
    'verified_count', v_count,
    'weekly_target', v_target,
    'streak', to_jsonb(v_streak)
  );
end;
$$;

grant execute on function public.goals_snapshot(uuid, uuid) to authenticated;
grant execute on function public.account_is_active(uuid) to authenticated;
grant execute on function public.activity_accepts_media(uuid) to authenticated;

-- Optional purge helper for ≤30-day ops (service role / cron)
create or replace function public.list_accounts_pending_purge(p_older_than_days int default 30)
returns table (user_id uuid, deleted_at timestamptz)
language sql
security definer
set search_path = public
as $$
  select p.id, p.deleted_at
  from public.profiles p
  where p.deleted_at is not null
    and p.deleted_at <= now() - make_interval(days => p_older_than_days);
$$;
-- Not granted to authenticated — service role / dashboard only

-- Nudge: reject deleted accounts
create or replace function public.send_nudge(
  p_group_id uuid,
  p_to_user_id uuid,
  p_message text default 'Time to move'
)
returns public.nudges
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_count int;
  v_nudge public.nudges;
begin
  if v_uid is null or not public.account_is_active(v_uid) then
    raise exception 'Account inactive';
  end if;
  if not public.is_active_member(p_group_id, v_uid) then
    raise exception 'Not a group member';
  end if;
  if not public.is_active_member(p_group_id, p_to_user_id) then
    raise exception 'Recipient not in group';
  end if;
  if v_uid = p_to_user_id then
    raise exception 'Cannot nudge yourself';
  end if;

  select count(*)::int into v_count
  from public.nudges
  where from_user_id = v_uid
    and group_id = p_group_id
    and created_at >= date_trunc('day', timezone('UTC', now()));

  if v_count >= 3 then
    raise exception 'Daily nudge limit reached (3 per group)';
  end if;

  insert into public.nudges (group_id, from_user_id, to_user_id, message)
  values (p_group_id, v_uid, p_to_user_id, coalesce(nullif(trim(p_message), ''), 'Time to move'))
  returning * into v_nudge;

  insert into public.inbox_items (user_id, kind, title, body, group_id, related_id)
  values (
    p_to_user_id,
    'nudge',
    'You were nudged',
    coalesce(nullif(trim(p_message), ''), 'Time to move'),
    p_group_id,
    v_nudge.id
  );

  return v_nudge;
end;
$$;
