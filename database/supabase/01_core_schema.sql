-- StudyBuddy on Supabase — 01: core schema (ADDITIVE ONLY)
-- Does NOT touch public.profiles (your existing table) — it is never recreated,
-- renamed, altered or overwritten by this file.
-- Safe to re-run: every statement is idempotent.

-- ---------- study_groups ------------------------------------------------------
-- One row per study group. `creator_id` is the owning student (auth.users).
create table if not exists public.study_groups (
  id          uuid primary key default gen_random_uuid(),
  group_name  text not null check (char_length(btrim(group_name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 500),
  creator_id  uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists idx_study_groups_creator on public.study_groups (creator_id);

-- ---------- group_members (junction: many students <-> many groups) -----------
-- UNIQUE(group_id, user_id) is the "no duplicate memberships" guarantee.
-- role: 'admin' (manages members/tasks) or 'member'.
create table if not exists public.group_members (
  id         bigint generated always as identity primary key,
  group_id   uuid not null references public.study_groups (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null default 'member' check (role in ('admin', 'member')),
  joined_at  timestamptz not null default now(),
  constraint group_members_unique unique (group_id, user_id)
);
create index if not exists idx_group_members_user  on public.group_members (user_id);
create index if not exists idx_group_members_group on public.group_members (group_id);

-- ---------- notes --------------------------------------------------------------
-- file_url stores the STORAGE PATH (e.g. 'notes/personal/<uid>/file.pdf'), never a
-- public URL — files are downloaded through signed URLs bounded by RLS.
-- group_id NULL  => private note; group_id set => visible to group members.
create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  group_id    uuid references public.study_groups (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) >= 1),
  description text not null default '' check (char_length(description) <= 2000),
  file_url    text not null default '' check (char_length(file_url) <= 500),
  created_at  timestamptz not null default now()
);
create index if not exists idx_notes_user  on public.notes (user_id);
create index if not exists idx_notes_group on public.notes (group_id);

-- ---------- tasks (group tasks, per your spec) ---------------------------------
create table if not exists public.tasks (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.study_groups (id) on delete cascade,
  assigned_by uuid not null references auth.users (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  due_date    date,
  status      text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  created_at  timestamptz not null default now()
);
create index if not exists idx_tasks_group  on public.tasks (group_id);
create index if not exists idx_tasks_due    on public.tasks (group_id, due_date);
create index if not exists idx_tasks_status on public.tasks (group_id, status);

-- ---------- progress (per student, per subject) -------------------------------
create table if not exists public.progress (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  subject              text not null check (char_length(btrim(subject)) >= 1),
  completion_percentage integer not null default 0 check (completion_percentage between 0 and 100),
  updated_at           timestamptz not null default now(),
  constraint progress_unique unique (user_id, subject)
);
create index if not exists idx_progress_user on public.progress (user_id);

-- keep progress.updated_at fresh on every update
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trg_progress_updated_at on public.progress;
create trigger trg_progress_updated_at
  before update on public.progress
  for each row execute function public.set_updated_at();

-- ---------- messages (group chat) ----------------------------------------------
create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  group_id        uuid not null references public.study_groups (id) on delete cascade,
  sender_id       uuid not null references auth.users (id) on delete cascade,
  message_content text not null check (char_length(btrim(message_content)) between 1 and 4000),
  created_at      timestamptz not null default now()
);
create index if not exists idx_messages_group_created on public.messages (group_id, created_at desc);
create index if not exists idx_messages_sender        on public.messages (sender_id);

-- ---------- notifications (private to each student) ----------------------------
-- Clients can never INSERT rows here (no insert policy in 02_rls.sql) — rows are
-- written only by SECURITY DEFINER triggers (see 03_triggers_and_backfill.sql),
-- so students cannot forge notifications.
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text not null check (char_length(btrim(title)) >= 1),
  message    text not null default '' check (char_length(message) <= 1000),
  is_read    boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_user_unread on public.notifications (user_id, is_read, created_at desc);
