# Implementation notes for the curious beginner

These are the decisions a senior engineer made while keeping things simple — and *why*.

## 1. Database: embedded SQLite (WAL) instead of hosted Postgres/Supabase

The brief preferred Supabase/Postgres. The build environment cannot reach those hosts, so the app ships with **`node:sqlite`**, Node 22's built-in driver — zero native compilation, zero external services, transactional, WAL-mode. The entire data layer is one module (`backend/src/db.js`) with prepared statements, so swapping to `pg` later touches ~3 files (see DEPLOYMENT.md §5 for the port checklist and RLS policy template).

**Authorisation** is enforced exactly where the data lives: every single query includes `WHERE user_id = ?` bound to the session's user id, on read, insert, update, delete, joins via subqueries. This is the same guarantee Supabase RLS provides, implemented as service-level enforcement since SQLite has no policy engine.

## 2. One `tasks` table instead of `assignments` + `study_tasks`

The brief suggested both. Functionally they are the same row shape. Merging them deleted a whole class of sync bugs. “Assignments” are simply `tasks.category = 'assignment'`; the UI calls them Tasks. Exam-prep suggestions and revision slots are generated as planner *work items* (not fake tasks), so nothing appears in your task list that you didn't create.

## 3. Why sessions avoid your classes without you doing anything

`scheduler.js` computes, per date: (a) your preferred study window from your profile, (b) concrete busy intervals from your timetable (minus per-date cancellations), (c) the free gaps. It then walks free gaps chronologically, filling them with the highest-scoring work: due soon, exam close, hard subject, low confidence, high importance. Sessions are 25–45 minutes, followed by a 10-minute gap (a real break, not a fiction). A light diversity rule stops one subject hogging every slot in a day. Scores are visible in the UI as each session’s “why this slot” reason — the engine is transparent, not a black box.

Re-planning deletes only `status='pending'` sessions in the target range. Completed and skipped sessions are history and are preserved. Replacing pending work asks you first (the API returns `409 PLAN_EXISTS` and the UI asks "Replace?").

## 4. Auth without localStorage

Sessions are httpOnly cookies (`SameSite=Lax`, `Secure` in production) — XSS can't exfiltrate the token because JavaScript never sees it. Passwords are bcrypt (cost 10). Rate limits blunt brute force. JWTs expire after 30 days; logout clears the cookie.

## 5. AI honesty

- Chat → Gemini (default `gemini-3.8-flash` with automatic fallback through `gemini-3.7-flash` then `gemini-2.5-flash`) with a system prompt containing **only** academic context. No name, email, college, or contact details are ever sent.
- Without `GEMINI_API_KEY`: endpoints return `503` with a human-readable explanation and the UI renders a configuration panel. There is no scripted "fake Buddy".
- Timetable import: PDF text is extracted **locally** with `pdf-parse`; images go to Gemini Vision. Output is a *draft table* — nothing reaches the database until you press “Save classes”. Uncertain fields are highlighted amber. Overlaps are detected server-side against your existing timetable; conflicts stop the save unless you explicitly allow them.

## 6. The focus timer doesn't drift

The circle animation is decoration; the truth is `endAt = Date.now() + remaining`. Every 250 ms the display is recomputed from the wall clock, so background-tab throttling, screen sleep or a stuttering CPU can't make a 25-minute session last 27. Completing a session writes a row (subject, minutes, label) that feeds streaks, analytics and achievements.

## 7. Achievements are earned, not sprinkled

`evaluateAchievements()` runs after real events (session completed, task completed, exam marked ready, focus logged). Each badge checks a store-derived metric — e.g. *Seven-Day Streak* needs 7 consecutive dates in `study_sessions(completed) ∪ focus_sessions`. Unlocks are idempotent (`INSERT OR IGNORE` on a natural key) and dedupe notifications so replays can't double-award.

## 8. Reminders without cron

A scheduler needs something to wake it. The backend instead *derives* due/overdue task and T-3-day exam reminders idempotently (`UNIQUE(user_id, dedupe_key)`) from actual data whenever the dashboard/notifications feed is loaded — restart-safe, no moving parts. When you deploy with a real cron (Render cron job hitting `POST /api/notifications/read-all` style probes, or systemd timers), the same function can be invoked on a schedule; see DEPLOYMENT.md.

## 9. What was deliberately left out (and why)

- **Email verification / HTML email templates** — no mail provider exists in the environment; the reset flow is complete and logs links when no provider is configured. Wiring `POST /api/auth/verify` is mechanical when you add one.
- **Browser push** — requires VAPID keys + a service worker + HTTPS. The in-app system is complete; the UI states the limitation instead of shipping a dead button.
- **Admin dashboard** — single-tenant-per-user design doesn't need one yet; multi-tenant SaaS would (see DEPLOYMENT.md §5).
- **File OCR offline** — no local OCR binary is available in the sandbox; `pdf-parse` handles digital PDFs, photos go through Gemini Vision.

## 10. Repo hygiene

`backend/data/` (SQLite + uploads), `node_modules/`, `frontend/dist/` and `.env` are git-ignored. The database is re-created from `backend/migrations/001_init.sql` on first boot. No secrets exist anywhere in the frontend bundle — all AI calls happen server-side.

## 8. Supabase (existing project) as the collaboration layer — Milestone 1

The brief's collaboration platform (groups/notes/tasks/messages/progress/notifications) was built on the
user's **existing** Supabase project (`csrvvbdbkonphhinxhhc`), never on a new one. The original
`public.profiles` table was not recreated/altered — only four additive policies were added to it.
Architecture is **hybrid**: Supabase Auth (email verification ON) is the single identity; the Express
planner keeps its local SQLite store keyed by the Supabase user id via a shadow `users` row. Express
verifies the Supabase access token server-side (`/auth/v1/user`, 60s cache, anon key only); the anon key
is the only credential anywhere near the client. Notifications are insert-denied for clients and
is_read-only via column privileges; storage is path-scoped by RLS (`personal/<uid>/`, `group/<gid>/`).
Details, limitations and verification evidence: [`docs/SUPABASE.md`](SUPABASE.md).
