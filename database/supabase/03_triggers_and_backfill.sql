-- StudyBuddy on Supabase — 03: triggers & backfill (ADDITIVE ONLY)
-- 1) Auto-create a public.profiles row on signup (satisfies NOT NULL full_name,
--    never duplicates, never touches existing rows).
-- 2) Backfill profiles for auth.users that pre-date this trigger (conflict-safe).
-- 3) Group creator automatically becomes an 'admin' member of their new group.
-- 4) New member joining a group notifies the group's creator.

-- ---------- 1) handle_new_user: auth.users -> public.profiles ------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, college, course)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), 'Student'),
    nullif(btrim(new.raw_user_meta_data ->> 'college'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'course'), '')
  )
  on conflict (id) do nothing;  -- idempotent: re-running or duplicate signups are safe
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 2) one-time, conflict-safe backfill ---------------------------------
insert into public.profiles (id, full_name, college, course)
select
  u.id,
  coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), 'Student'),
  nullif(btrim(u.raw_user_meta_data ->> 'college'), ''),
  nullif(btrim(u.raw_user_meta_data ->> 'course'), '')
from auth.users u
on conflict (id) do nothing;

-- ---------- 3) creator becomes first admin member --------------------------------
create or replace function public.handle_new_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.group_members (group_id, user_id, role)
  values (new.id, new.creator_id, 'admin')
  on conflict (group_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_study_group_created on public.study_groups;
create trigger on_study_group_created
  after insert on public.study_groups
  for each row execute function public.handle_new_group();

-- ---------- 4) joining a group notifies the creator ------------------------------
create or replace function public.handle_new_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_creator uuid;
  v_name    text;
begin
  select g.creator_id into v_creator from public.study_groups g where g.id = new.group_id;

  -- Suppress the self-notification for the creator's auto-added admin row.
  if v_creator is null or v_creator = new.user_id then
    return new;
  end if;

  select coalesce(nullif(btrim(p.full_name), ''), 'A student')
    into v_name
    from public.profiles p where p.id = new.user_id;

  insert into public.notifications (user_id, title, message)
  values (
    v_creator,
    'New group member',
    v_name || ' joined your study group.'
  );
  return new;
end;
$$;

drop trigger if exists on_group_member_added on public.group_members;
create trigger on_group_member_added
  after insert on public.group_members
  for each row execute function public.handle_new_member();
