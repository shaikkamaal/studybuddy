import { Link } from 'react-router-dom';
import { Home } from 'lucide-react';
import Buddy from '../components/Buddy';

export default function NotFound() {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 text-center">
      <Buddy size={130} mood="sleep" />
      <p className="font-display text-6xl font-extrabold text-primary-200">404</p>
      <h1 className="font-display text-xl font-extrabold text-ink">Buddy got lost in the library…</h1>
      <p className="max-w-xs text-sm font-semibold text-muted">This page doesn't exist — but your study streak is safe at home.</p>
      <Link to="/" className="btn-primary mt-2"><Home size={17} /> Back to dashboard</Link>
    </div>
  );
}
