-- Patch: nudge response RLS + soft-delete loop fix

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

drop policy if exists nudges_update on public.nudges;
create policy nudges_update on public.nudges for update to authenticated
  using (to_user_id = auth.uid() or from_user_id = auth.uid())
  with check (to_user_id = auth.uid() or from_user_id = auth.uid());

grant update on public.nudges to authenticated;
