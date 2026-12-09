import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2, AlertCircle, ArrowRight, Check } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';

const passwordScore = (pw: string) => [pw.length >= 8, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /[0-9]/.test(pw), /[^a-zA-Z0-9]/.test(pw)].filter(Boolean).length;

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const score = passwordScore(password);
  const strengthLabel = ['Too weak', 'Getting there', 'Good', 'Strong', 'Excellent'][score];

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('Please enter your full name.');
    setBusy(true);
    try {
      await register(name.trim(), email.trim(), password);
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="Free forever. Set up in under two minutes."
      footer={<>Already have an account? <Link to="/login" className="font-extrabold text-primary-600 hover:text-primary-700 hover:underline">Log in</Link></>}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
            <AlertCircle size={18} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}
        <div>
          <label className="label" htmlFor="name">Full name</label>
          <input id="name" autoComplete="name" required className="input" placeholder="Ada Lovelace" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="email" required className="input" placeholder="you@college.edu" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <div className="relative">
            <input id="password" type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={8} className="input pr-12" placeholder="At least 8 characters, with a number"
              value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {password && (
            <div className="mt-2">
              <div className="flex gap-1">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${score > i ? ['bg-rose-400', 'bg-amber-400', 'bg-mint-400', 'bg-mint-500'][Math.max(0, score - 1)] : 'bg-primary-100'}`} />
                ))}
              </div>
              <p className="mt-1 text-[11px] font-bold text-muted">{strengthLabel}{score >= 2 && <Check size={11} className="inline" />}</p>
            </div>
          )}
        </div>
        <button type="submit" disabled={busy} className="btn-primary w-full !py-3 text-base">
          {busy ? <Loader2 className="animate-spin" size={20} /> : <>Create account <ArrowRight size={18} /></>}
        </button>
        <p className="text-center text-[11px] font-semibold leading-relaxed text-muted">
          By creating an account you agree to store your academic data on this server. Your password is hashed with bcrypt — never stored in plain text.
        </p>
      </form>
    </AuthShell>
  );
}
