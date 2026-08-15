-- Storage bucket for activity proof photos (private; signed URLs)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'activity-proofs',
  'activity-proofs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

-- Path convention: {group_id}/{user_id}/{activity_id}/{facing}.jpg
create policy activity_proofs_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'activity-proofs'
    and public.is_active_member((storage.foldername(name))[1]::uuid)
  );

create policy activity_proofs_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'activity-proofs'
    and auth.uid()::text = (storage.foldername(name))[2]
    and public.is_active_member((storage.foldername(name))[1]::uuid)
  );

create policy activity_proofs_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'activity-proofs'
    and (
      auth.uid()::text = (storage.foldername(name))[2]
      or public.is_group_owner((storage.foldername(name))[1]::uuid)
    )
  );
