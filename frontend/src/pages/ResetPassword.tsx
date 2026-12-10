import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import api, { ApiError } from '../lib/api';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

// Supabase mode: the recovery email link lands here with a session in the URL
// hash (detectSessionInUrl in lib/supabase.ts picks it up). No token input.
// Legacy mode: the link carries ?token=<one-time-token> for the Express backend.
export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const supabaseMode = isSupabaseConfigured;
  const token = params.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [linkChecked, setLinkChecked] = useState(!supabaseMode);

  useEffect(() => {
    if (!supabaseMode || !supabase) return;
    let active = true;
    const timeout = window.setTimeout(() => { if (active) setLinkChecked(true); }, 3000);
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active && session) { setRecoveryReady(true); setLinkChecked(true); }
    });
    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) { setRecoveryReady(true); setLinkChecked(true); }
    });
    return () => { active = false; window.clearTimeout(timeout); sub.subscription.unsubscribe(); };
  }, [supabaseMode]);

  const linkOk = supabaseMode ? recoveryReady : Boolean(token);

  useEffect(() => {
    if (supabaseMode) {
      if (linkChecked && !recoveryReady) setError('This reset link is invalid or has expired. Please request a new one.');
    } else if (!token) {
      setError('This reset link is missing its token. Please request a new one.');
    }
  }, [supabaseMode, linkChecked, recoveryReady, token]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    try {
      if (supabaseMode && supabase) {
        const { error: updErr } = await supabase.auth.updateUser({ password });
        if (updErr) throw new ApiError(400, 'AUTH', updErr.message);
        await supabase.auth.signOut();  // force a fresh login with the new password
      } else {
        await api('/auth/reset-password', { method: 'POST', body: { token, password } });
      }
      setDone(true);
      window.setTimeout(() => navigate('/login', { replace: true }), 2500);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (supabaseMode && !linkChecked) {
    return (
      <AuthShell title="Checking your reset link…" subtitle="One moment while we verify the link." footer={<Link to="/login" className="font-extrabold text-primary-600 hover:underline">Back to log in</Link>}>
        <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary-500" size={32} /></div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Make it strong — at least 8 characters with a number."
      footer={<Link to="/login" className="font-extrabold text-primary-600 hover:underline">Back to log in</Link>}
    >
      {done ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-mint-200 bg-mint-50 px-5 py-8 text-center">
          <CheckCircle2 size={40} className="text-mint-500" />
          <p className="font-display font-bold text-ink">Password updated!</p>
          <p className="text-sm font-medium text-muted">Taking you to the log in page…</p>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
              <AlertCircle size={18} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}
          <div>
            <label className="label" htmlFor="password">New password</label>
            <div className="relative">
              <input id="password" type={show ? 'text' : 'password'} required minLength={8} autoComplete="new-password" className="input pr-12" value={password} onChange={(e) => setPassword(e.target.value)} disabled={!linkOk} />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="confirm">Confirm new password</label>
            <input id="confirm" type={show ? 'text' : 'password'} required autoComplete="new-password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={!linkOk} />
          </div>
          <button type="submit" disabled={busy || !linkOk} className="btn-primary w-full !py-3">
            {busy ? <Loader2 className="animate-spin" size={20} /> : 'Update password'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
