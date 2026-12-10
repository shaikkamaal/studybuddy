import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, MailCheck, ArrowLeft, AlertCircle } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import api, { ApiError } from '../lib/api';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const addr = email.trim().toLowerCase();
      if (isSupabaseConfigured && supabase) {
        // Always resolves — Supabase never reveals whether the email exists.
        await supabase.auth.resetPasswordForEmail(addr, { redirectTo: `${window.location.origin}/reset-password` });
      } else {
        await api('/auth/forgot-password', { method: 'POST', body: { email: addr } });
      }
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="We'll send you a secure reset link."
      footer={<Link to="/login" className="inline-flex items-center gap-1.5 font-extrabold text-primary-600 hover:underline"><ArrowLeft size={15} /> Back to log in</Link>}
    >
      {sent ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-mint-200 bg-mint-50 px-5 py-8 text-center">
          <MailCheck size={40} className="text-mint-500" />
          <p className="font-display font-bold text-ink">Check your inbox</p>
          <p className="max-w-xs text-sm font-medium text-muted">
            If an account exists for <span className="font-bold text-ink">{email}</span>, a reset link is on its way. The link expires in 30 minutes.
          </p>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
              <AlertCircle size={18} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" required autoComplete="email" className="input" placeholder="you@college.edu" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <button type="submit" disabled={busy} className="btn-primary w-full !py-3">
            {busy ? <Loader2 className="animate-spin" size={20} /> : 'Send reset link'}
          </button>
          <p className="text-center text-[11px] font-semibold leading-relaxed text-muted">
            The link expires shortly and can only be used once. If it does not arrive, check your spam folder.
          </p>
        </form>
      )}
    </AuthShell>
  );
}
