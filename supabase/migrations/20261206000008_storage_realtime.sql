-- SplitMate 0008 · storage buckets/policies and realtime

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('receipts', 'receipts', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('workspace-icons', 'workspace-icons', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- receipts (private): `{workspace_id}/{expense_id}/{file}`; served through short-lived signed URLs.
create policy "receipts: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts' and private.is_member(private.try_uuid((storage.foldername(name))[1])));
create policy "receipts: expense editors upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'receipts' and private.can_upload_receipt(name));
create policy "receipts: uploader or admin delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'receipts' and (
      (owner_id = (select auth.uid())::text
        and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'member'))
      or private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'admin')
    )
  );

-- avatars (public read): `{user_id}/{file}`.
create policy "avatars: own folder read" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: own folder upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: own folder update" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: own folder delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- workspace-icons (public read): `{workspace_id}/{file}`; admins write.
create policy "workspace-icons: members read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'workspace-icons'
    and private.is_member(private.try_uuid((storage.foldername(name))[1]))
  );
create policy "workspace-icons: admins upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'workspace-icons'
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'admin')
  );
create policy "workspace-icons: admins update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'workspace-icons'
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'admin')
  )
  with check (
    bucket_id = 'workspace-icons'
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'admin')
  );
create policy "workspace-icons: admins delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'workspace-icons'
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'admin')
  );

-- Realtime: notification inserts are streamed to their owner (RLS applies to postgres_changes).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;
