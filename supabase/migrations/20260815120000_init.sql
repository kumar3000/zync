-- Zync v1 schema + RLS
-- Privacy: Private | Entire group only (Selected-members deferred).
-- Solo groups allowed; max 6 members.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.is_active_member(p_group_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.group_members gm
    where gm.group_id = p_group_id
      and gm.user_id = p_user_id
      and gm.status = 'active'
  );
$$;

create or replace function public.is_group_owner(p_group_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.groups g
    where g.id = p_group_id
      and g.owner_id = p_user_id
  );
$$;

create or replace function public.active_member_count(p_group_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int
  from public.group_members gm
  where gm.group_id = p_group_id
    and gm.status = 'active';
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  avatar_url text,
  onboarding_complete boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 60),
  emoji text,
  owner_id uuid not null references public.profiles (id),
  timezone text not null default 'UTC',
  open_invite_default boolean not null default false,
  weekly_target int not null default 3 check (weekly_target between 1 and 14),
  created_at timestamptz not null default now()
);

create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  status text not null default 'active' check (status in ('active', 'left')),
  joined_at timestamptz not null default now(),
  unique (group_id, user_id)
);

create index group_members_user_idx on public.group_members (user_id) where status = 'active';
create index group_members_group_idx on public.group_members (group_id) where status = 'active';

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  code text not null unique,
  created_by uuid not null references public.profiles (id),
  max_uses int not null default 5 check (max_uses between 1 and 5),
  use_count int not null default 0 check (use_count >= 0),
  expires_at timestamptz not null,
  open_invite boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.join_requests (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid references public.invites (id) on delete set null,
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  created_at timestamptz not null default now(),
  resolved_by uuid references public.profiles (id),
  resolved_at timestamptz,
  unique (group_id, user_id, status)
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  activity_type text not null check (activity_type in ('workout', 'run', 'walk', 'gym', 'custom')),
  custom_label text,
  notes text,
  duration_minutes int check (duration_minutes is null or duration_minutes > 0),
  verified boolean not null default false,
  log_started_at timestamptz not null,
  captured_at timestamptz,
  created_at timestamptz not null default now()
);

create index activities_group_created_idx on public.activities (group_id, created_at desc);

create table public.activity_media (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities (id) on delete cascade,
  storage_path text not null,
  camera_facing text not null check (camera_facing in ('rear', 'front')),
  created_at timestamptz not null default now()
);

create table public.mood_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  mood_score int not null check (mood_score between 1 and 5),
  note text,
  entry_date date not null,
  visibility text not null default 'private' check (visibility in ('private', 'group')),
  group_id uuid references public.groups (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, entry_date),
  check (
    (visibility = 'private' and group_id is null)
    or (visibility = 'group' and group_id is not null)
  )
);

create table public.cycle_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  started_on date not null,
  ended_on date,
  coarse_status text not null default 'none'
    check (coarse_status in (
      'period_window', 'follicular', 'ovulation_window', 'luteal', 'low_energy', 'none'
    )),
  symptoms text,
  share_low_energy_only boolean not null default true,
  visibility text not null default 'private' check (visibility in ('private', 'group')),
  group_id uuid references public.groups (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (visibility = 'private' and group_id is null)
    or (visibility = 'group' and group_id is not null)
  )
);

create table public.share_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  field_key text not null check (field_key in ('mood', 'cycle')),
  visibility text not null default 'private' check (visibility in ('private', 'group')),
  updated_at timestamptz not null default now(),
  unique (user_id, group_id, field_key)
);

create table public.nudges (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  from_user_id uuid not null references public.profiles (id) on delete cascade,
  to_user_id uuid not null references public.profiles (id) on delete cascade,
  message text not null default 'Time to move',
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  response text check (response is null or response = 'on_it'),
  check (from_user_id <> to_user_id)
);

create index nudges_rate_idx on public.nudges (from_user_id, group_id, created_at);

create table public.push_tokens (
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null,
  platform text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, token)
);

create table public.notification_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  activity_posted boolean not null default true,
  nudged boolean not null default true,
  invite boolean not null default true,
  weekly_recap boolean not null default true,
  mood_cycle_digest boolean not null default true,
  marketing boolean not null default false
);

create table public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('nudge', 'invite', 'activity', 'weekly_recap', 'system')),
  title text not null,
  body text not null,
  group_id uuid references public.groups (id) on delete set null,
  related_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index inbox_user_idx on public.inbox_items (user_id, created_at desc);

create table public.streaks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  current_streak int not null default 0 check (current_streak >= 0),
  longest_streak int not null default 0 check (longest_streak >= 0),
  last_completed_week_start date,
  primary key (user_id, group_id)
);

-- ---------------------------------------------------------------------------
-- Auth bootstrap
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;

  insert into public.notification_prefs (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger mood_entries_updated_at
  before update on public.mood_entries
  for each row execute function public.set_updated_at();

create trigger cycle_events_updated_at
  before update on public.cycle_events
  for each row execute function public.set_updated_at();

create trigger share_settings_updated_at
  before update on public.share_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Group lifecycle RPCs
-- ---------------------------------------------------------------------------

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
  if v_uid is null then
    raise exception 'Not authenticated';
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
begin
  if not public.is_active_member(p_group_id, v_uid) then
    raise exception 'Not a group member';
  end if;

  select coalesce(p_open_invite, open_invite_default) into v_open
  from public.groups where id = p_group_id;

  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.invites (group_id, code, created_by, max_uses, expires_at, open_invite)
  values (p_group_id, v_code, v_uid, v_uses, now() + interval '48 hours', v_open)
  returning * into v_invite;

  return v_invite;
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
begin
  if v_uid is null then
    raise exception 'Not authenticated';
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

  if v_invite.use_count >= v_invite.max_uses then
    raise exception 'Invite has no uses left';
  end if;

  if public.is_active_member(v_invite.group_id, v_uid) then
    return jsonb_build_object('status', 'already_member', 'group_id', v_invite.group_id);
  end if;

  v_count := public.active_member_count(v_invite.group_id);
  if v_count >= 6 then
    raise exception 'Group is full (max 6)';
  end if;

  update public.invites
  set use_count = use_count + 1
  where id = v_invite.id;

  if v_invite.open_invite then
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
    delete from public.groups where id = p_group_id;
    -- Storage cleanup handled by Edge Function / storage policies on delete
    return jsonb_build_object('status', 'group_deleted');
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

create or replace function public.remove_member(p_group_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_group_owner(p_group_id, auth.uid()) then
    raise exception 'Only owner can remove members';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Owner cannot remove self; use leave_group';
  end if;

  update public.group_members
  set status = 'left', role = 'member'
  where group_id = p_group_id and user_id = p_user_id and status = 'active';
end;
$$;

create or replace function public.transfer_ownership(p_group_id uuid, p_new_owner uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_group_owner(p_group_id, auth.uid()) then
    raise exception 'Only owner can transfer';
  end if;
  if not public.is_active_member(p_group_id, p_new_owner) then
    raise exception 'Target must be active member';
  end if;

  update public.groups set owner_id = p_new_owner where id = p_group_id;
  update public.group_members set role = 'member' where group_id = p_group_id and user_id = auth.uid();
  update public.group_members set role = 'owner' where group_id = p_group_id and user_id = p_new_owner;
end;
$$;

-- ---------------------------------------------------------------------------
-- Nudge (rate limit 3 / sender / group / UTC day)
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Activity post (server validates capture window for verified)
-- ---------------------------------------------------------------------------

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
  v_ok boolean;
begin
  select * into v_act from public.activities where id = p_activity_id for update;
  if not found or v_act.user_id <> v_uid then
    raise exception 'Activity not found';
  end if;

  v_ok := p_verified
    and p_captured_at is not null
    and p_captured_at <= v_act.log_started_at + interval '120 seconds'
    and exists (select 1 from public.activity_media m where m.activity_id = p_activity_id);

  update public.activities
  set
    verified = v_ok,
    captured_at = case when v_ok then p_captured_at else null end
  where id = p_activity_id
  returning * into v_act;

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

-- Week start Mon in group timezone
create or replace function public.group_week_start(p_group_id uuid, p_ts timestamptz default now())
returns date
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz text;
  v_local timestamp;
begin
  select timezone into v_tz from public.groups where id = p_group_id;
  v_tz := coalesce(v_tz, 'UTC');
  v_local := p_ts at time zone v_tz;
  return (date_trunc('week', v_local::timestamp))::date;
end;
$$;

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
  select weekly_target into v_target from public.groups where id = p_group_id;
  v_week := public.group_week_start(p_group_id);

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

  if v_count >= v_target then
    if v_streak.last_completed_week_start = v_week then
      return v_streak;
    end if;

    v_prev := (v_week - 7);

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

create or replace function public.soft_delete_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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

  -- Leave all groups (triggers owner transfer / hard delete)
  perform public.leave_group(gm.group_id)
  from public.group_members gm
  where gm.user_id = v_uid and gm.status = 'active';
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.invites enable row level security;
alter table public.join_requests enable row level security;
alter table public.activities enable row level security;
alter table public.activity_media enable row level security;
alter table public.mood_entries enable row level security;
alter table public.cycle_events enable row level security;
alter table public.share_settings enable row level security;
alter table public.nudges enable row level security;
alter table public.push_tokens enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.inbox_items enable row level security;
alter table public.streaks enable row level security;

-- Profiles
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.group_members me
      join public.group_members them on them.group_id = me.group_id
      where me.user_id = auth.uid() and me.status = 'active'
        and them.user_id = profiles.id and them.status = 'active'
    )
  );

create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() and deleted_at is null)
  with check (id = auth.uid());

-- Groups
create policy groups_select on public.groups for select to authenticated
  using (public.is_active_member(id) or owner_id = auth.uid());

create policy groups_update on public.groups for update to authenticated
  using (public.is_group_owner(id))
  with check (public.is_group_owner(id));

create policy groups_delete on public.groups for delete to authenticated
  using (public.is_group_owner(id));

-- Members
create policy members_select on public.group_members for select to authenticated
  using (public.is_active_member(group_id) or user_id = auth.uid());

-- Invites: members can read; create via RPC
create policy invites_select on public.invites for select to authenticated
  using (public.is_active_member(group_id));

-- Join requests
create policy join_requests_select on public.join_requests for select to authenticated
  using (public.is_active_member(group_id) or user_id = auth.uid());

-- Activities
create policy activities_select on public.activities for select to authenticated
  using (public.is_active_member(group_id));

create policy activities_insert on public.activities for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.is_active_member(group_id)
  );

create policy activities_update on public.activities for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy activities_delete on public.activities for delete to authenticated
  using (user_id = auth.uid() or public.is_group_owner(group_id));

-- Activity media
create policy activity_media_select on public.activity_media for select to authenticated
  using (
    exists (
      select 1 from public.activities a
      where a.id = activity_id and public.is_active_member(a.group_id)
    )
  );

create policy activity_media_insert on public.activity_media for insert to authenticated
  with check (
    exists (
      select 1 from public.activities a
      where a.id = activity_id and a.user_id = auth.uid()
    )
  );

-- Mood: owner always; group members only when visibility=group and same group
create policy mood_select on public.mood_entries for select to authenticated
  using (
    user_id = auth.uid()
    or (
      visibility = 'group'
      and group_id is not null
      and public.is_active_member(group_id)
    )
  );

create policy mood_insert on public.mood_entries for insert to authenticated
  with check (user_id = auth.uid());

create policy mood_update on public.mood_entries for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy mood_delete on public.mood_entries for delete to authenticated
  using (user_id = auth.uid());

-- Cycle (same privacy model; symptoms only visible to owner via client projection when shared)
create policy cycle_select on public.cycle_events for select to authenticated
  using (
    user_id = auth.uid()
    or (
      visibility = 'group'
      and group_id is not null
      and public.is_active_member(group_id)
    )
  );

create policy cycle_insert on public.cycle_events for insert to authenticated
  with check (user_id = auth.uid());

create policy cycle_update on public.cycle_events for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy cycle_delete on public.cycle_events for delete to authenticated
  using (user_id = auth.uid());

-- Share settings
create policy share_settings_select on public.share_settings for select to authenticated
  using (user_id = auth.uid() or public.is_active_member(group_id));

create policy share_settings_upsert on public.share_settings for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member(group_id));

create policy share_settings_update on public.share_settings for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Nudges
create policy nudges_select on public.nudges for select to authenticated
  using (
    from_user_id = auth.uid()
    or to_user_id = auth.uid()
    or public.is_active_member(group_id)
  );

-- Push / prefs / inbox / streaks
create policy push_tokens_all on public.push_tokens for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy notification_prefs_all on public.notification_prefs for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy inbox_select on public.inbox_items for select to authenticated
  using (user_id = auth.uid());

create policy inbox_update on public.inbox_items for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy streaks_select on public.streaks for select to authenticated
  using (public.is_active_member(group_id));

-- Grants for RPCs
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, update, delete on public.groups to authenticated;
grant select on public.group_members to authenticated;
grant select on public.invites to authenticated;
grant select on public.join_requests to authenticated;
grant select, insert, update, delete on public.activities to authenticated;
grant select, insert on public.activity_media to authenticated;
grant select, insert, update, delete on public.mood_entries to authenticated;
grant select, insert, update, delete on public.cycle_events to authenticated;
grant select, insert, update on public.share_settings to authenticated;
grant select on public.nudges to authenticated;
grant select, insert, update, delete on public.push_tokens to authenticated;
grant select, insert, update on public.notification_prefs to authenticated;
grant select, update on public.inbox_items to authenticated;
grant select on public.streaks to authenticated;

grant execute on function public.create_group(text, text, text) to authenticated;
grant execute on function public.create_invite(uuid, boolean, int) to authenticated;
grant execute on function public.redeem_invite(text) to authenticated;
grant execute on function public.resolve_join_request(uuid, boolean) to authenticated;
grant execute on function public.leave_group(uuid) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.transfer_ownership(uuid, uuid) to authenticated;
grant execute on function public.send_nudge(uuid, uuid, text) to authenticated;
grant execute on function public.finalize_activity(uuid, boolean, timestamptz) to authenticated;
grant execute on function public.recompute_streak(uuid, uuid) to authenticated;
grant execute on function public.soft_delete_account() to authenticated;
grant execute on function public.group_week_start(uuid, timestamptz) to authenticated;
grant execute on function public.is_active_member(uuid, uuid) to authenticated;
grant execute on function public.is_group_owner(uuid, uuid) to authenticated;
