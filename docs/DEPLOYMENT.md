# Deploying StudyBuddy

The app is a **single Node process**: Express serves the API *and* the built React SPA, with all state in one SQLite file. That makes it cheap and boring to host. This guide covers (a) the simple path, (b) Docker, (c) hardening for real multi-user production, and (d) migrating to PostgreSQL/Supabase with row-level security.

---

## 1. The boring path (any VM)

```bash
# On the server (Ubuntu/Debian, Node ≥ 22.5)
git clone <your-fork> studybuddy && cd studybuddy

cd frontend && npm ci && npm run build && cd ..
cd backend  && npm ci

cat > .env <<'ENV'
NODE_ENV=production
PORT=8000
JWT_SECRET=<generate: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))">
APP_URL=https://studybuddy.yourdomain.com
COOKIE_SECURE=true
GEMINI_API_KEY=            # optional but recommended
RESEND_API_KEY=            # optional, for password-reset emails
MAIL_FROM="StudyBuddy <no-reply@yourdomain.com>"
ENV

npm start   # or with pm2:  pm2 start "npm start" --name studybuddy
```

Put **Caddy** or **nginx** in front for HTTPS:

```
# Caddyfile
studybuddy.yourdomain.com {
    reverse_proxy localhost:8000
}
```

Back **up** `backend/data/studybuddy.db` nightly (`sqlite3 studybuddy.db ".backup '/backups/studybuddy-$(date +%F).db'"`) — it contains every table and the upload manifest. Uploads live in `backend/data/uploads/`.

## 2. Docker

```dockerfile
# Dockerfile (repo root)
FROM node:22-alpine AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/ ./
COPY --from=web /app/frontend/dist /app/frontend/dist
ENV NODE_ENV=production PORT=8000
EXPOSE 8000
VOLUME ["/app/backend/data"]
CMD ["npm", "start"]
```

```bash
docker build -t studybuddy .
docker run -d -p 8000:8000 -v studybuddy-data:/app/backend/data --env-file backend/.env studybuddy
```

## 3. PaaS (Render / Railway / Fly.io)

- **Render — easiest:** the repo ships a `render.yaml` blueprint (New → Blueprint → pick this repo). It pins `NODE_VERSION=22.22.3` (mandatory — `node:sqlite` needs Node ≥ 22.5), generates a strong `JWT_SECRET` automatically, and points `DATA_DIR` at the service filesystem. **Free tier caveat:** Render's free instances have an *ephemeral* filesystem — every redeploy wipes the SQLite database and uploads. Attach a persistent disk mounted at `/opt/render/project/src/backend/data` (paid instance) for persistent data.
- **Render (manual Web Service)** if you don't use the blueprint — these exact values:
  - Root directory: *(repo root — do NOT set it to `backend/`)*
  - Build command: `cd frontend && npm ci && npm run build && cd ../backend && npm ci --omit=dev`
  - Start command: `cd backend && npm start`
  - Health check path: `/`
  - Env vars: `NODE_VERSION=22.22.3`, `NODE_ENV=production`, `COOKIE_SECURE=true`, `JWT_SECRET=<random>`, `APP_URL=https://<your-service>.onrender.com`, `GEMINI_API_KEY`/`RESEND_API_KEY` optional.
  - Common mistakes: leaving Node on the default old version (crashes at boot with `node:sqlite` not found), setting Root Directory to `backend/` (the build then can't find `frontend/`), or forgetting `npm ci` for the frontend (backend serves nothing → blank page).
- **Railway**: same shape — root directory = repo root, build `cd frontend && npm ci && npm run build && cd ../backend && npm ci --omit=dev`, start `cd backend && npm start`, `NODE_VERSION=22.22.3`.
- **Fly.io**: `fly launch` with the Dockerfile, `fly volumes create studybuddy_data`, `fly secrets set JWT_SECRET=...`.
- Free tiers with ephemeral filesystems will **lose user data on redeploy** — always attach a volume or migrate to Postgres (below).

## 4. Hardening checklist (before real users)

- [x] bcrypt password hashing (cost 10), no plaintext anywhere
- [x] httpOnly + SameSite=Lax session cookie; `COOKIE_SECURE=true` behind HTTPS
- [x] Parameterised SQL only; no string-built queries
- [x] `X-Frame-Options: DENY`, `nosniff`, CSP, `Referrer-Policy`, `Permissions-Policy`
- [x] Rate limiting on auth and chat endpoints (per IP, in-memory — swap for Redis if you scale to multiple instances)
- [x] Per-user scoping on **every** query (equivalent to RLS — see below)
- [x] Body size limits (1 MB JSON, 10 MB uploads), avatar type/size validation
- [ ] Rotate `JWT_SECRET` only with awareness that all sessions invalidate
- [ ] Put the app behind HTTPS; do not expose port 8000 directly
- [ ] Add `www` → apex redirect; keep `APP_URL` in sync (reset links)
- [ ] Configure log rotation / journald for `npm start`
- [ ] Optionally set `GEMINI_API_KEY` spend alerts in Google AI Studio

## 5. PostgreSQL / Supabase migration (the “real RLS” path)

> **Status: implemented (Milestone 1).** The collaboration half of StudyBuddy now runs on your
> existing Supabase project — tables, RLS, triggers, storage and Supabase Auth are live there.
> See [`SUPABASE.md`](SUPABASE.md) for the architecture, the security model and the exact
> setup (Site URL, redirect URLs, env vars). The checklist below remains valid for the
> remaining SQLite-owned data (planner/analytics) if you ever want to move it too.


The schema (`backend/migrations/001_init.sql`) is written to port directly:

| SQLite | PostgreSQL |
|---|---|
| `TEXT` uuid/ids | `UUID PRIMARY KEY DEFAULT gen_random_uuid()` |
| `INTEGER` flags (0/1) | `BOOLEAN NOT NULL DEFAULT false` |
| `datetime('now')` defaults | `timestamptz NOT NULL DEFAULT now()` |
| `substr(created_at,1,10)` | `(created_at AT TIME ZONE 'UTC')::date` |
| `UNIQUE (user_id, dedupe_key)` | same |

Then enable RLS and policies per user-owned table, e.g.:

```sql
ALTER TABLE subjects ENABLE ROW LEVEL SECURITY;
CREATE POLICY subjects_owner ON subjects
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
-- repeat for: profiles, examinations, timetable_entries, timetable_exceptions,
-- tasks, study_plans, study_sessions, focus_sessions, notifications,
-- chat_conversations, chat_messages (via join), user_achievements, uploaded_files
```

If you use **Supabase**, you additionally get hosted Postgres, `auth.users` (swap `password_*` flows to Supabase Auth or keep this API's auth and just use Postgres as a store), managed backups and a dashboard. Keep the Express layer for the deterministic planner — Supabase can't host it — or port `scheduler.js` to an Edge Function.

## 6. AI configuration (Gemini)

`GEMINI_API_KEY` from <https://aistudio.google.com/apikey>. Used for:

1. **Buddy AI chat** (`backend/src/gemini.js`) — system prompt carries *only* academic context (subjects, exams, due tasks, today's plan). No email, name, college or personal identifiers are sent.
2. **Timetable extraction** — images are inlined to Gemini Vision; PDFs have their text extracted locally with `pdf-parse` first. Returned drafts are **never saved automatically**; the student reviews/edits an amber-highlighted draft table and confirms explicitly.

No key? The endpoints return `503 AI_NOT_CONFIGURED` with an honest message and every other feature keeps working. There is no simulated “fake AI” fallback anywhere in the codebase.

## 7. Environment variable reference

See `backend/.env.example`. All secrets stay server-side; the frontend bundle contains no keys.

## 8. Operations

- **Logs**: startup line + per-request `METHOD /api/... → status (ms)` in development; errors always logged. Mail is logged when no provider is configured.
- **Backups**: copy `backend/data/studybuddy.db` (online backups are safe — WAL mode) + `backend/data/uploads/`.
- **Restore**: stop the service, drop in the files, start.
- **Migrations**: numbered SQL files in `backend/migrations/` are applied idempotently at boot and recorded in `_migrations`.

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| `JWT_SECRET is not set` warning | Set it in `.env` (ephemeral secret regenerates each restart → everyone is logged out on deploy) |
| Login works then 401s on refresh assets | Cookie not marked `Secure` on HTTP vs HTTPS mismatch — set `COOKIE_SECURE` correctly |
| AI chat 503 | Expected without `GEMINI_API_KEY` — see §6 |
| Reset emails never arrive | Expected without `RESEND_API_KEY`; read the link from server logs or configure Resend |
| Empty charts after fresh install | Progress needs completed Pomodoro/planner sessions — do two, charts appear |
