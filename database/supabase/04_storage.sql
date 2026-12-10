-- StudyBuddy on Supabase — 04: storage buckets & policies (ADDITIVE ONLY)
-- Buckets:
--   avatars   (public read, ≤5 MB, images only)   -> personal profile images
--   notes     (private,  ≤10 MB, pdf/images/docs) -> study notes
--   resources (private,  ≤10 MB)                  -> shared study resources
-- Path convention (enforced by the policies below):
--   personal:  <bucket>/personal/<uid>/<file>
--   group:     <bucket>/group/<group_id>/<file>
-- Storing the PATH in Postgres (notes.file_url) and serving through signed URLs
-- keeps every download inside RLS. Never mark user files 'public'.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 5242880,
   array['image/png', 'image/jpeg', 'image/webp']),
  ('notes', 'notes', false, 10485760,
   array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain',
         'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('resources', 'resources', false, 10485760, null)
on conflict (id) do nothing;

-- ---------- avatars: anyone can view (public bucket); only owner writes ---------
drop policy if exists "avatars: public read" on storage.objects;
create policy "avatars: public read" on storage.objects
  for select using (bucket_id = 'avatars');

drop policy if exists "avatars: owner write" on storage.objects;
create policy "avatars: owner write" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars: owner update" on storage.objects;
create policy "avatars: owner update" on storage.objects
  for update to authenticated using (
    bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
  ) with check (
    bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars: owner delete" on storage.objects;
create policy "avatars: owner delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------- notes & resources: private, path-scoped by RLS -----------------------
-- READ:  personal folder owned by you, OR group folder of a group you belong to.
drop policy if exists "notes-resources: member read" on storage.objects;
create policy "notes-resources: member read" on storage.objects
  for select to authenticated using (
    bucket_id in ('notes', 'resources') and (
      (   (storage.foldername(name))[1] = 'personal'
      and (storage.foldername(name))[2] = auth.uid()::text)
      or  (   (storage.foldername(name))[1] = 'group'
          and public.is_group_member(((storage.foldername(name))[2])::uuid, auth.uid()))
    )
  );

-- WRITE: same scope; any group member may add a file, personal folder is yours alone.
drop policy if exists "notes-resources: member write" on storage.objects;
create policy "notes-resources: member write" on storage.objects
  for insert to authenticated with check (
    bucket_id in ('notes', 'resources') and (
      (   (storage.foldername(name))[1] = 'personal'
      and (storage.foldername(name))[2] = auth.uid()::text)
      or  (   (storage.foldername(name))[1] = 'group'
          and public.is_group_member(((storage.foldername(name))[2])::uuid, auth.uid()))
    )
  );

-- UPDATE/REPLACE: same scope as write.
drop policy if exists "notes-resources: member update" on storage.objects;
create policy "notes-resources: member update" on storage.objects
  for update to authenticated using (
    bucket_id in ('notes', 'resources') and (
      (   (storage.foldername(name))[1] = 'personal'
      and (storage.foldername(name))[2] = auth.uid()::text)
      or  (   (storage.foldername(name))[1] = 'group'
          and public.is_group_member(((storage.foldername(name))[2])::uuid, auth.uid()))
    )
  ) with check (
    bucket_id in ('notes', 'resources') and (
      (   (storage.foldername(name))[1] = 'personal'
      and (storage.foldername(name))[2] = auth.uid()::text)
      or  (   (storage.foldername(name))[1] = 'group'
          and public.is_group_member(((storage.foldername(name))[2])::uuid, auth.uid()))
    )
  );

-- DELETE: personal = you; group = group creator/admin only.
drop policy if exists "notes-resources: delete scoped" on storage.objects;
create policy "notes-resources: delete scoped" on storage.objects
  for delete to authenticated using (
    bucket_id in ('notes', 'resources') and (
      (   (storage.foldername(name))[1] = 'personal'
      and (storage.foldername(name))[2] = auth.uid()::text)
      or  (   (storage.foldername(name))[1] = 'group'
          and (   public.is_group_creator(((storage.foldername(name))[2])::uuid, auth.uid())
              or  public.is_group_admin(((storage.foldername(name))[2])::uuid, auth.uid())))
    )
  );
