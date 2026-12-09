# Database

`schema.sql` is a copy of `backend/migrations/001_init.sql` (the source of truth) — here for visibility.
The migration runner applies migrations idempotently at backend startup and records them in `_migrations`.
See `../docs/DEPLOYMENT.md` §5 for the PostgreSQL/Supabase port.
