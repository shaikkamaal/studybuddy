import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import api, { ApiError } from '../lib/api';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) setError('This reset link is missing its token. Please request a new one.');
  }, [token]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(true);
      window.setTimeout(() => navigate('/login', { replace: true }), 2500);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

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
              <input id="password" type={show ? 'text' : 'password'} required minLength={8} autoComplete="new-password" className="input pr-12" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="confirm">Confirm new password</label>
            <input id="confirm" type={show ? 'text' : 'password'} required autoComplete="new-password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          <button type="submit" disabled={busy || !token} className="btn-primary w-full !py-3">
            {busy ? <Loader2 className="animate-spin" size={20} /> : 'Update password'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
