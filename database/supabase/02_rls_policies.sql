-- StudyBuddy on Supabase — 02: Row Level Security (ADDITIVE ONLY)
-- Every policy is created idempotently (drop if exists -> create).
-- Model: SECURITY DEFINER helper functions answer membership questions without
-- recursively re-entering RLS on group_members. All helpers use a fixed
-- search_path and fully-qualified names.

-- ---------- helper: is this user a member of the group? ------------------------
create or replace function public.is_group_member(p_group uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members gm
    where gm.group_id = p_group and gm.user_id = p_user
  );
$$;

-- ---------- helper: is this user a group ADMIN? --------------------------------
create or replace function public.is_group_admin(p_group uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members gm
    where gm.group_id = p_group and gm.user_id = p_user and gm.role = 'admin'
  );
$$;

-- ---------- helper: is this user the group's creator? --------------------------
create or replace function public.is_group_creator(p_group uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.study_groups g
    where g.id = p_group and g.creator_id = p_user
  );
$$;

-- Helpers are for the authenticated role only.
revoke all on function public.is_group_member(uuid, uuid) from public, anon;
revoke all on function public.is_group_admin(uuid, uuid)  from public, anon;
revoke all on function public.is_group_creator(uuid, uuid) from public, anon;
grant execute on function public.is_group_member(uuid, uuid) to authenticated;
grant execute on function public.is_group_admin(uuid, uuid)  to authenticated;
grant execute on function public.is_group_creator(uuid, uuid) to authenticated;

-- ---------- enable RLS everywhere (idempotent) ---------------------------------
alter table public.study_groups  enable row level security;
alter table public.group_members enable row level security;
alter table public.notes         enable row level security;
alter table public.tasks         enable row level security;
alter table public.progress      enable row level security;
alter table public.messages      enable row level security;
alter table public.notifications enable row level security;
-- your existing public.profiles already has RLS enabled; we only ADD policies.

-- =========================== profiles (additive) ===============================
-- Owners can read/insert/update their own row. Group-mates can also read each
-- other's (name/college/course) — required to show member lists. To make profiles
-- strictly private again, delete the "peers" select policy.
drop policy if exists "profiles: own read"   on public.profiles;
create policy "profiles: own read" on public.profiles
  for select to authenticated using (auth.uid() = id);

drop policy if exists "profiles: peers read" on public.profiles;
create policy "profiles: peers read" on public.profiles
  for select to authenticated using (
    exists (
      select 1
      from public.group_members mine
      join public.group_members theirs on theirs.group_id = mine.group_id
      where mine.user_id = auth.uid() and theirs.user_id = profiles.id
    )
  );

drop policy if exists "profiles: own insert" on public.profiles;
create policy "profiles: own insert" on public.profiles
  for insert to authenticated with check (auth.uid() = id);

drop policy if exists "profiles: own update" on public.profiles;
create policy "profiles: own update" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
-- No delete policy: profiles die with the auth user (ON DELETE CASCADE), not via clients.

-- =========================== study_groups =======================================
drop policy if exists "groups: read if member or creator" on public.study_groups;
create policy "groups: read if member or creator" on public.study_groups
  for select to authenticated
  using (creator_id = auth.uid() or public.is_group_member(id, auth.uid()));

drop policy if exists "groups: creator can insert" on public.study_groups;
create policy "groups: creator can insert" on public.study_groups
  for insert to authenticated with check (creator_id = auth.uid());

drop policy if exists "groups: creator can update" on public.study_groups;
create policy "groups: creator can update" on public.study_groups
  for update to authenticated using (creator_id = auth.uid()) with check (creator_id = auth.uid());

drop policy if exists "groups: creator can delete" on public.study_groups;
create policy "groups: creator can delete" on public.study_groups
  for delete to authenticated using (creator_id = auth.uid());

-- =========================== group_members =====================================
drop policy if exists "members: read same group" on public.group_members;
create policy "members: read same group" on public.group_members
  for select to authenticated using (public.is_group_member(group_id, auth.uid()));

-- Self-join (student adds themselves) OR a creator/admin adds someone.
-- Note: group UUIDs are unguessable; join is still restricted to authenticated users.
drop policy if exists "members: join self or be added" on public.group_members;
create policy "members: join self or be added" on public.group_members
  for insert to authenticated with check (
    user_id = auth.uid()
    or public.is_group_creator(group_id, auth.uid())
    or public.is_group_admin(group_id, auth.uid())
  );

-- Leave yourself, or a creator/admin removes someone — but a plain admin may NOT
-- remove the creator. The creator can always remove anyone.
drop policy if exists "members: leave or manage" on public.group_members;
create policy "members: leave or manage" on public.group_members
  for delete to authenticated using (
    user_id = auth.uid()
    or public.is_group_creator(group_id, auth.uid())
    or (public.is_group_admin(group_id, auth.uid())
        and not exists (
          select 1 from public.study_groups g
          where g.id = group_members.group_id and g.creator_id = group_members.user_id
        ))
  );

-- Role changes: creators and admins only; nobody can demote the creator.
drop policy if exists "members: admins manage roles" on public.group_members;
create policy "members: admins manage roles" on public.group_members
  for update to authenticated
  using (public.is_group_creator(group_id, auth.uid()) or public.is_group_admin(group_id, auth.uid()))
  with check (
    (public.is_group_creator(group_id, auth.uid()) or public.is_group_admin(group_id, auth.uid()))
    and not exists (
      select 1 from public.study_groups g
      where g.id = group_members.group_id and g.creator_id = group_members.user_id
    )
  );

-- =========================== notes ==============================================
drop policy if exists "notes: read own or group notes" on public.notes;
create policy "notes: read own or group notes" on public.notes
  for select to authenticated
  using (user_id = auth.uid() or (group_id is not null and public.is_group_member(group_id, auth.uid())));

drop policy if exists "notes: create own (group members only in groups)" on public.notes;
create policy "notes: create own (group members only in groups)" on public.notes
  for insert to authenticated with check (
    user_id = auth.uid()
    and (group_id is null or public.is_group_member(group_id, auth.uid()))
  );

drop policy if exists "notes: modify own only" on public.notes;
create policy "notes: modify own only" on public.notes
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and (group_id is null or public.is_group_member(group_id, auth.uid())));

drop policy if exists "notes: delete own only" on public.notes;
create policy "notes: delete own only" on public.notes
  for delete to authenticated using (user_id = auth.uid());

-- =========================== tasks ==============================================
drop policy if exists "tasks: members can read" on public.tasks;
create policy "tasks: members can read" on public.tasks
  for select to authenticated using (public.is_group_member(group_id, auth.uid()));

drop policy if exists "tasks: members can create" on public.tasks;
create policy "tasks: members can create" on public.tasks
  for insert to authenticated with check (
    assigned_by = auth.uid() and public.is_group_member(group_id, auth.uid())
  );

-- Any member can move a task through todo -> in_progress -> done.
drop policy if exists "tasks: members can update" on public.tasks;
create policy "tasks: members can update" on public.tasks
  for update to authenticated
  using (public.is_group_member(group_id, auth.uid()))
  with check (public.is_group_member(group_id, auth.uid()));

drop policy if exists "tasks: creator of task or group staff can delete" on public.tasks;
create policy "tasks: creator of task or group staff can delete" on public.tasks
  for delete to authenticated using (
    assigned_by = auth.uid()
    or public.is_group_creator(group_id, auth.uid())
    or public.is_group_admin(group_id, auth.uid())
  );

-- =========================== progress ===========================================
drop policy if exists "progress: own rows only (select)" on public.progress;
create policy "progress: own rows only (select)" on public.progress
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "progress: own rows only (insert)" on public.progress;
create policy "progress: own rows only (insert)" on public.progress
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "progress: own rows only (update)" on public.progress;
create policy "progress: own rows only (update)" on public.progress
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "progress: own rows only (delete)" on public.progress;
create policy "progress: own rows only (delete)" on public.progress
  for delete to authenticated using (user_id = auth.uid());

-- =========================== messages ===========================================
drop policy if exists "messages: members can read" on public.messages;
create policy "messages: members can read" on public.messages
  for select to authenticated using (public.is_group_member(group_id, auth.uid()));

drop policy if exists "messages: members can post as themselves" on public.messages;
create policy "messages: members can post as themselves" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid() and public.is_group_member(group_id, auth.uid())
  );

drop policy if exists "messages: sender or group creator can delete" on public.messages;
create policy "messages: sender or group creator can delete" on public.messages
  for delete to authenticated using (
    sender_id = auth.uid() or public.is_group_creator(group_id, auth.uid())
  );
-- No UPDATE policy: chat messages are immutable through the API (avoid rewriting history).

-- =========================== notifications ======================================
drop policy if exists "notifications: own read" on public.notifications;
create policy "notifications: own read" on public.notifications
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "notifications: own mark read/unread" on public.notifications;
create policy "notifications: own mark read/unread" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "notifications: own delete" on public.notifications;
create policy "notifications: own delete" on public.notifications
  for delete to authenticated using (user_id = auth.uid());
-- NO INSERT policy: clients cannot forge notifications. Rows arrive via
-- SECURITY DEFINER triggers (see 03_triggers_and_backfill.sql).
-- Students may flip ONLY is_read — they cannot edit the title/message text.
revoke update on public.notifications from authenticated;
grant update (is_read) on public.notifications to authenticated;
