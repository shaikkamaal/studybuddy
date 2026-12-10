// Supabase token verification for the hybrid architecture.
// The browser signs in with Supabase Auth and sends its *access token* as a
// Bearer token. We verify it against Supabase's own /auth/v1/user endpoint
// using ONLY the anon (publishable) key — never the service-role key, which
// must not exist anywhere in this codebase or in the frontend bundle.
//
// Verified Supabase users are mapped onto the local SQLite `users` table
// (keyed by the same UUID) so planner/tasks/focus/analytics keep working with
// zero changes to their user_id scoping.
import crypto from 'node:crypto';
import db from './db.js';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// Short-lived cache so a burst of API calls doesn't hammer the auth server.
const cache = new Map();
const TTL_MS = 60_000;
const MAX_ENTRIES = 500;
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

export async function verifySupabaseToken(token) {
  if (!supabaseConfigured) return null;
  const key = hashToken(token);
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.user;
  try {
    const resp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return null;
    const u = await resp.json();
    if (!u || !u.id || !u.email) return null;
    const rawName = String(u.user_metadata?.full_name || u.user_metadata?.name || '').trim();
    const name = (rawName.length >= 2 ? rawName : String(u.email).split('@')[0]).slice(0, 80);
    const user = { id: u.id, email: String(u.email).toLowerCase(), name };
    if (cache.size >= MAX_ENTRIES) cache.clear();
    cache.set(key, { user, exp: Date.now() + TTL_MS });
    return user;
  } catch (err) {
    console.warn('[supabase] token verification failed:', err?.message || err);
    return null;
  }
}

// Create (or reuse) the local SQLite shadow row for a verified Supabase user.
// If a *legacy* local account already exists with the same email, we reuse it
// (the Supabase sign-in proved control of that inbox) so the student's existing
// planner data carries over instead of being orphaned.
export function provisionLocalUser(sUser) {
  const byId = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(sUser.id);
  if (byId) {
    db.prepare('UPDATE users SET email = ?, name = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .run(sUser.email, sUser.name, sUser.id);
    return { id: sUser.id, name: sUser.name, email: sUser.email };
  }
  const byEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(sUser.email);
  if (byEmail) {
    console.warn(`[supabase] email ${sUser.email} matches a legacy local account; reusing it.`);
    db.prepare('INSERT OR IGNORE INTO profiles (user_id) VALUES (?)').run(byEmail.id);
    return { id: byEmail.id, name: sUser.name, email: sUser.email };
  }
  db.prepare("INSERT INTO users (id, name, email, password_hash) VALUES (?,?,?,'supabase-managed')")
    .run(sUser.id, sUser.name, sUser.email);
  db.prepare('INSERT OR IGNORE INTO profiles (user_id) VALUES (?)').run(sUser.id);
  return { id: sUser.id, name: sUser.name, email: sUser.email };
}
