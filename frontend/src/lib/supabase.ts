// Supabase client (browser). Uses ONLY the publishable anon key, which is safe
// to ship in the bundle — row level security on every table is the actual
// access control. NEVER put the service-role key here or anywhere client-side.
//
// If the env vars are absent the app falls back to the legacy cookie-JWT auth
// flow (useful before the migration is configured). Vite exposes them because
// they are prefixed with VITE_.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '') || '';
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';

export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,       // session survives reloads (stored by supabase-js, not our code)
        autoRefreshToken: true,     // access tokens are short-lived; refresh is automatic
        detectSessionInUrl: true,   // needed for email-confirmation & password-recovery links
      },
    })
  : null;
