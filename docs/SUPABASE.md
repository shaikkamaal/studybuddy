# StudyBuddy × Supabase — Collaboration Platform (Milestone 1)

**What this is:** your existing Supabase project **"StudyBuddy"** now hosts the collaboration
half of StudyBuddy (groups, members, notes, tasks, progress, messages, notifications) with
real row level security, a signup-triggered profile bootstrap, and storage buckets —
wired into this app as the single sign-in method (hybrid architecture).

**What did NOT change:** your `public.profiles` table was never recreated, renamed, altered
or overwritten. Four **new policies** were *added* to it (see below). The app's planner /
focus timer / analytics / timetable / AI chat keep running on the local Express + SQLite
side exactly as before, now authenticated via your Supabase session.

---

## 1. Architecture (hybrid)

```
┌──────────────┐        Supabase Auth (email + password, email verification ON)
│   Browser    │ ──────────────────────────────┐
│  (React SPA) │                               ▼
│              │                     ┌────────────────────┐
│  anon key    │  Bearer <access    │  Supabase Auth     │
│  in bundle   │ ───token>─────────►│  /auth/v1/user     │
│              │                     └─────────┬──────────┘
│  RLS-protected│                               │ verified identity
│  Supabase    │ ◄──────REST/RLS───────────────┤ (uuid = auth.users.id)
│  tables      │   (used directly by the app   │
└──────┬───────┘    for collaboration data      │
       │             once the UI ships — M2)    │
       │             ┌──────────────────────────▼─────────────┐
       └────────────►│  Express backend (planner, chat, etc.) │
                     │  verifies the same Bearer token against│
                     │  Supabase, maps it to a local SQLite   │
                     │  shadow user (id = Supabase uuid)      │
                     └─────────────────────────────────────────┘
```

**Why hybrid?** Supabase Auth is a hosted, production-grade identity system with email
verification and password recovery built in; the deterministic planner engine
(`scheduler.js`) is long, stateful, transactional code that belongs on a real server, not
in RLS or Edge Functions. The Express API therefore accepts the *same* Supabase access
token the browser already holds (verified server-side via `/auth/v1/user`, cached 60s) and
provisions a local shadow row so every `WHERE user_id = ?` keeps working.

**Identity rule:** one login, one account. Supabase is the source of truth for who you are;
SQLite only stores per-user app data, keyed by the Supabase user id.

---

## 2. The tables (what each one is for)

| Table | Purpose | Primary key | Foreign keys |
|---|---|---|---|
| `public.profiles` | **YOUR ORIGINAL TABLE — untouched.** One row per auth user: full_name (NOT NULL), college, course | `id` = `auth.users.id` | `id → auth.users(id) ON DELETE CASCADE` |
| `public.study_groups` | One row per study group; `creator_id` owns it | `id` uuid | `creator_id → auth.users(id) CASCADE` |
| `public.group_members` | **Junction** resolving the many↔many between students and groups; carries `role` (`admin`/`member`) | `id` bigint identity | `group_id → study_groups CASCADE`, `user_id → auth.users CASCADE` |
| `public.notes` | Uploaded/written notes; `group_id NULL` ⇒ private, set ⇒ shared with that group | `id` uuid | `user_id → auth.users CASCADE`, `group_id → study_groups CASCADE` |
| `public.tasks` | Group tasks with due date + status | `id` uuid | `group_id → study_groups CASCADE`, `assigned_by → auth.users CASCADE` |
| `public.progress` | Per-student, per-subject completion % (0–100) | `id` uuid | `user_id → auth.users CASCADE` |
| `public.messages` | Group chat, immutable through the API | `id` uuid | `group_id → study_groups CASCADE`, `sender_id → auth.users CASCADE` |
| `public.notifications` | Private to the recipient; only `is_read` is client-writable | `id` uuid | `user_id → auth.users CASCADE` |

### Constraints you get for free (integrity, not policy)
- `group_members`: **`UNIQUE(group_id, user_id)`** — duplicate memberships are impossible at the database level. `role CHECK IN ('admin','member')`.
- `progress`: `UNIQUE(user_id, subject)` + `completion_percentage BETWEEN 0 AND 100`; `updated_at` maintained by trigger.
- `tasks`: `status CHECK IN ('todo','in_progress','done')`.
- `notes`: `file_url` capped at 500 chars, must be a storage **path**, never a public URL.
- `messages`: `1..4000` chars; `notifications.title` ≥ 1 char.
- All `created_at`/`updated_at` are `timestamptz DEFAULT now()`.
- `ON DELETE CASCADE` everywhere intentional: delete a user or a group ⇒ its memberships, notes, tasks, messages, progress and notifications go with it. Nothing is left dangling.

### Indexes (read paths you'll actually hit)
`study_groups(creator_id)`, `group_members(user_id)` / `group_members(group_id)`,
`notes(user_id)` / `notes(group_id)`, `tasks(group_id)`, `tasks(group_id, due_date)`,
`tasks(group_id, status)`, `progress(user_id)`, `messages(group_id, created_at DESC)` ← paginated chat,
`notifications(user_id, is_read, created_at DESC)` ← unread badge + list.

---

## 3. Security model (RLS — the database itself says no)

Row level security is **enabled on every table** (verified). Policies below; helpers
`is_group_member`, `is_group_admin`, `is_group_creator` are `SECURITY DEFINER`, `STABLE`,
`search_path = ''`, granted to `authenticated` only — they answer membership questions
without recursively re-entering RLS, and cannot be abused to escalate.

**profiles** — own row: read/insert/update. Plus a `peers read` select policy so group
members can see each other's name/college/course (required for member lists).
No delete policy → profiles can only disappear via auth-user cascade.
*To make profiles strictly private again, delete the `"profiles: peers read"` policy.*

**study_groups** — read: members or creator · insert: caller = creator · update/delete: creator only.

**group_members** — read: fellow group members · join: self-join **or** added by creator/admin ·
leave: self; creator/admin can remove others, **but a plain admin cannot remove the creator** ·
role changes: creator/admin only, and nobody can demote the creator.

**notes** — read: own notes, or notes in a group you belong to · create: as yourself, only into groups you belong to · modify/delete: owner only.

**tasks** — read/create/update: group members · delete: task author **or** group creator/admin.

**progress / notifications** — owner only (all verbs). Notifications: clients have **no
INSERT policy at all** (cannot forge them) and a **column-level privilege** granting only
`UPDATE(is_read)` — title/message are immutable even for the owner.

**storage.objects** (buckets `notes`, `resources` private ≤10 MB; `avatars` public ≤5 MB, images only):
path convention `personal/<uid>/<file>` and `group/<group_id>/<file>` is enforced by policy:
- read personal → you; read group → members of that group
- write → personal: yours only; group: any member
- delete → personal: yours; group: creator/admin only
- avatars → anyone reads (public bucket), you write/update/delete only under `avatars/<your-uid>/`.

Storing **paths** (not URLs) in `notes.file_url` + signing at download time is what keeps
files inside the RLS perimeter. Nothing is served publicly except avatars.

### What is *not* exposed
- The **service-role key** is not used anywhere — not in the repo, not in env files, not in the bundle. Everything above works with the anon key + RLS.
- No client can insert into `notifications`; no client can read another user's `progress`; a student who is **not** in a group sees nothing of it (empty list, no error oracle).

### Verification performed on your project (2026-12-09)
- Migration status: 4 migrations applied via the Supabase migration API (rollback-on-failure); all statements idempotent.
- RLS enabled: `profiles*, study_groups, group_members, notes, tasks, progress, messages, notifications, storage.objects/buckets` (*your own table — pre-existing setting).
- Policies present: 29 on `public` + 9 on `storage` (count them in the dashboard under Authentication → Policies).
- Negative test (as role `authenticated`, foreign JWT claims): forged `notifications` INSERT → **`new row violates row-level security policy`** ✅; `UPDATE notifications SET title=…` → **`permission denied for table notifications`** (column privilege) ✅; reads return 0 rows without errors ✅.
- Your `profiles` table: **0 rows deleted/updated/altered**; auth users: 0.

---

## 4. Signup → profile bootstrap (Phase 4)

Your project has email confirmation **enabled** (`mailer_autoconfirm = false` — correct).

1. Student registers with full name + email + password (min 6; we recommend 8+).
2. The `on_auth_user_created` trigger (`handle_new_user`) inserts the matching
   `public.profiles` row — `full_name` from the signup metadata, falling back to `'Student'`
   so the `NOT NULL` constraint can never fail. `ON CONFLICT DO NOTHING` ⇒ no duplicates, ever.
3. A confirmation email is sent. Until the student clicks it, login is refused with a
   friendly "confirm your email first" message (mapped in `AuthContext`).
4. A one-time, conflict-safe **backfill** already ran for any pre-existing auth users
   (there were none — insert affected 0 rows; existing profile rows were not touched).
5. Forgot password → Supabase recovery email with a link expiring in 1 h (your project
   default) landing on `/reset-password` (`detectSessionInUrl` picks it up) →
   `supabase.auth.updateUser({ password })` → signed out → fresh login.
6. Logout clears the browser session; local app state clears immediately.

---

## 5. Setting it up (what you must do — I cannot see your dashboard)

1. **Supabase dashboard → Project Settings → API** — copy *Project URL* and *anon public* key.
   (Never the `service_role` key — it bypasses RLS entirely.)
2. **Backend** (`backend/.env` locally; Render env vars in production):
   `SUPABASE_URL` and `SUPABASE_ANON_KEY` (same values).
3. **Frontend dev mode** (`frontend/.env.local`): `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`. For production the build inlines them, so on Render set
   `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` as **env vars on the web service**
   (they're in `render.yaml` with `sync: false` — set them in the dashboard).
4. **Auth → URL Configuration**: set **Site URL** to your app origin
   (e.g. `https://<your-service>.onrender.com`, and `http://localhost:5173` for dev) and add
   those exact origins to **Redirect URLs** — required for email-confirmation and
   password-recovery links to land back in the app.
5. Deploy/restart. Sign up a test student → they must receive the confirmation email →
   confirm → log in → **Supabase Dashboard → Table Editor → public.profiles shows the new
   row** — that's the end-to-end proof of the whole chain.

---

## 6. Known limitations & deliberate choices (honest list)

- **Collaboration UI is Milestone 2** — tables, RLS, triggers and storage exist and are
  verified, but no page in the app reads/writes them yet. The register/login flow is live.
- **Planner data stays in SQLite.** Migrating it to Supabase would be a data move, not a
  schema move; ask when you want it. Shadow user rows map `auth.users.id → users.id`.
  If a legacy local account already used the same email as a Supabase account, it is
  **reused** (the Supabase login proved control of that inbox) so planner history carries over.
- **Account deletion** removes app data + files. The Supabase Auth identity itself cannot be
  deleted without the service-role key, which this codebase deliberately never holds; a
  dashboard-side delete (Authentication → Users) is needed for a full wipe.
- **Group join policy** is self-join by UUID possession (UUIDs are unguessable; the join
  still requires authentication). Invite-only groups need an `invite_code`/`join_requests`
  table — tell me and I'll add it.
- `messages` are immutable through the API (no UPDATE policy) — deliberate audit-friendly chat.
- Legacy bcrypt auth endpoints still exist as a fallback for installs without Supabase env
  vars; with `SUPABASE_*` set, all sign-ins go through Supabase.
- Service health, email deliverability (Supabase's built-in emailer is rate-limited to a few
  per hour — fine for testing, switch to custom SMTP for production), and Postgres backups
  are your dashboard's domain; I only see the project via the API.

## 7. Rollback (nothing here is destructive)

The four migrations are additive. To undo before Milestone 2 lands real data:
`drop trigger … on auth.users; drop function handle_new_user, handle_new_group, handle_new_member;`
then `drop table if exists messages, notifications, progress, tasks, notes, group_members, study_groups;`
and remove the `profiles` policies + storage policies. With 0 rows present this loses nothing.

## 8. Migration files
`database/supabase/01_core_schema.sql` · `02_rls_policies.sql` · `03_triggers_and_backfill.sql` ·
`04_storage.sql` — keep them; they are the source of truth and re-runnable (idempotent).
