# StudyBuddy 🤖

**Your friendly AI academic companion.** StudyBuddy helps college students organize class timetables, subjects, exams, assignments and study plans — with a deterministic scheduling engine, honest progress analytics and Buddy, a little robot who keeps you company (and accountable, politely).

> Built as a genuinely functional full-stack app: real authentication, persistent storage, per-student data isolation, and server-side AI integration. Nothing is a static mock-up.

![stack](https://img.shields.io/badge/stack-React%20%C2%B7%20TypeScript%20%C2%B7%20Vite%20%C2%B7%20Tailwind%20%C2%B7%20Express%20%C2%B7%20SQLite-4f7df0)

---

## What's inside

| Area | What works today |
|---|---|
| **Auth** | Register (bcrypt), login, logout, session cookies (httpOnly), password reset via token (email delivery optional, console fallback), change password, rate-limited auth endpoints |
| **Onboarding** | 4-step wizard: college/degree → academic year/semester → daily availability & preferred study time → subject quick-add with difficulty/understanding meters |
| **Dashboard** | Greeting + Buddy's contextual advice, today's classes, today's plan (complete inline), upcoming exams with countdown, pending tasks, weekly stats, streak |
| **Timetable** | Weekly calendar (desktop hour-grid + mobile agenda), weekly recurring & one-time classes, per-date cancellation, overlap detection with explicit override, **PDF/image import via AI with editable pre-save review** |
| **AI Planner** | Deterministic engine: scores tasks by exam urgency, deadlines, difficulty, confidence, importance and priority; never schedules during classes; 25–45 min sessions with breaks; preserves completed sessions on re-plan; daily & weekly generation; manual add/edit/skip/complete |
| **Subjects & Exams** | Full CRUD, 1–5 importance/difficulty/understanding meters, color coding, exam prep status tracking |
| **Tasks** | Categories, priorities, due dates, overdue highlighting, filters/sort/search, completion history |
| **Buddy AI Chat** | Context-aware answers grounded in *your* records (subjects, exams, tasks, today's plan). **Requires `GEMINI_API_KEY`** — without it you get a clear “not configured” notice, never fake AI output |
| **Focus Timer** | True Pomodoro (25/5/15 defaults, customisable), clock-based ticking (survives tab switching), WebAudio chime, sessions saved to DB, streaks |
| **Progress** | Weekly bar chart, 30-day activity area chart, subject-wise pie, completion rate, 30-day consistency, data-grounded recommendations — all computed from real records |
| **Notifications** | In-app inbox with dedupe (exam T-3d, task due/overdue, plan ready, achievements); read/unread/delete; settings toggles |
| **Achievements** | 7 badges awarded from actual activity (first session, 7-day streak, 10 tasks, 500 focus minutes, 25 hours, 25 sessions, exam ready) |

## Quick start

Requires **Node.js ≥ 22.5** (uses the built-in `node:sqlite` driver — zero native dependencies) and npm.

```bash
# 1. Backend
cd backend
cp .env.example .env     # optional for dev; set JWT_SECRET at minimum
npm install
npm start                # serves API on :8000

# 2. Frontend (in another terminal)
cd frontend
npm install
npm run build            # build once — the backend serves frontend/dist
# ...the app is now live at http://localhost:8000

# Dev mode with hot reload instead:
cd frontend && npm run dev   # http://localhost:5173 (proxies /api → :8000)
```

Open <http://localhost:8000>, create an account, finish the 30-second onboarding, and generate your first plan.

### Environment variables

See [`backend/.env.example`](backend/.env.example). Highlights:

| Variable | Required | Purpose |
|---|---|---|
| `JWT_SECRET` | **production** | Signs session tokens. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `PORT` | no (8000) | Server port; serves API + built frontend together |
| `APP_URL` | recommended | Absolute URL used in password-reset links |
| `COOKIE_SECURE` | prod on HTTPS | Adds `Secure` to the session cookie |
| `GEMINI_API_KEY` | no* | Enables Buddy AI chat + timetable OCR/extraction. *Without it AI endpoints return an honest 503 and everything else works |
| `GEMINI_MODEL` | no | Defaults to `gemini-3.8-flash` (fallback chain: 3.7, then 2.5) |
| `RESEND_API_KEY` | no | Sends real password-reset emails. Without it the reset link is printed to the server console |
| `DATA_DIR` | no | Where the SQLite DB + uploads live (default `backend/data/`) |
| `SUPABASE_URL` | no* | Your existing Supabase project URL (`https://<ref>.supabase.co`). *Without it, the app uses legacy cookie auth and collaboration features stay offline |
| `SUPABASE_ANON_KEY` | no* | Supabase **anon (publishable)** key — bounded by RLS. NEVER the service-role key |
| `VITE_SUPABASE_URL` | no* | Same value, baked into the frontend bundle at build time |
| `VITE_SUPABASE_ANON_KEY` | no* | Same value as `SUPABASE_ANON_KEY` |

> **Supabase (M1):** your existing project now hosts the collaboration schema (groups,
> notes, tasks, messages, progress, notifications) with real RLS, a signup-triggered
> profile bootstrap and storage buckets — login is Supabase Auth (email verification +
> password recovery). Full architecture, security model and setup steps:
> [`docs/SUPABASE.md`](docs/SUPABASE.md).

## Architecture

```
┌──────────────────────────────┐         ┌─────────────────────────────────┐
│ React 18 + TS + Tailwind     │  /api/* │ Express (node:http)             │
│ (vite build → frontend/dist) │ ──────► │  · auth (bcrypt + JWT cookie)   │
│ Sidebar + mobile bottom nav  │ cookie  │  · scheduler.js (deterministic) │
└──────────────────────────────┘         │  · gemini.js (optional AI)      │
                                         │  · routes/* (scoped by user_id) │
                                         └───────────┬─────────────────────┘
                                                     │ prepared statements
                                         ┌───────────▼─────────────────────┐
                                         │ SQLite (node:sqlite, WAL)       │
                                         │ migrations/001_init.sql         │
                                         │ every row carries user_id       │
                                         └─────────────────────────────────┘
```

**Why SQLite instead of hosted Postgres/Supabase?** The sandbox this project was built in can't reach external database hosts, and Supabase wasn't provisionable from the execution environment. SQLite (embedded, transactional, WAL-mode) keeps the app fully self-contained and deployable anywhere with zero external services. The schema maps 1:1 onto PostgreSQL (see [`docs/SUPABASE.md`](docs/SUPABASE.md) for the implemented Supabase integration and [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for the general migration path).

**Data isolation:** every query is bound to `req.userId` from the verified session — the same discipline PostgreSQL RLS enforces, applied at the data-access layer. `foreign_keys = ON`, `ON DELETE CASCADE` (or `SET NULL`) for owned data, `UNIQUE` constraints for indexes/dedupe, CHECK constraints on every enum.

**AI is never trusted to schedule.** The LLM (when configured) only powers chat and timetable extraction. Plans are produced by `backend/src/scheduler.js`, a transparent scoring/constraints engine, and any AI-extracted timetable is reviewed by you before a single row is inserted.

## Testing it (≈10 minutes)

1. `npm run build` in `frontend/`, `npm start` in `backend/`, open `:8000`.
2. Register → onboarding → add 2 subjects (rate difficulty/understanding honestly).
3. Add a class on today, a task due soon, an exam ≤ 10 days away.
4. **Timetable**: add/edit/delete class; try saving an overlapping class (must be rejected, then allow with the “I understand” checkbox); Import file button.
5. **AI Planner**: Generate day plan — sessions must not overlap your class, start inside your preferred window, include 10-min gaps; complete one; regenerate (pending sessions replaced, completed preserved).
6. **Progress**: charts reflect the sessions you completed (real aggregates).
7. **Focus**: run a short session (change durations in Profile → preferences); confirm it appears in Progress.
8. Register a *second* account in a private window — confirm no data from account #1 is visible.
9. Try `GEMINI_API_KEY=` blank → Chat shows the configuration notice (this is intended behaviour, not a bug).
10. Delete account flow in Profile → Security (type password + tick the box).

## Project layout

```
backend/    Express API — routes/, scheduler.js, gemini.js, migrations/
frontend/   React SPA — pages/, components/ (Layout, Buddy SVG, ui primitives)
docs/       Deployment + operations guides
database/   (reserved for exported SQL)
```

## Honest limitations

- **Password reset email** needs `RESEND_API_KEY` (or any SMTP substitute you wire into `backend/src/mailer.js`). Without it, links are printed to the server log — workable, not magical.
- **Browser push notifications** are not wired (needs VAPID keys + service worker); in-app notifications are fully functional and the limitation is stated in the UI.
- **Email verification** is not enforced (no mail provider by default).
- AI features need a key; the app is designed to degrade gracefully, not to pretend.

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for production deployment (Docker, Render/Railway/Fly, HTTPS, Postgres migration, RLS policy template).
