import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Sparkles, LineChart, ShieldCheck } from 'lucide-react';
import buddyHero from '../assets/buddy-hero.png';

const PERKS = [
  { icon: CalendarDays, text: 'Timetables, exams and tasks — beautifully organised' },
  { icon: Sparkles, text: 'An AI planner that fits study around your real life' },
  { icon: LineChart, text: 'Honest progress analytics and focus streaks' },
  { icon: ShieldCheck, text: 'Private by design — your data stays yours' },
];

export default function AuthShell({ title, subtitle, children, footer }: {
  title: string; subtitle: string; children: ReactNode; footer?: ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-mist lg:grid lg:grid-cols-2">
      {/* Left: brand panel */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-primary-500 via-lavender-500 to-mint-400 lg:flex lg:flex-col lg:justify-between lg:p-10 xl:p-14">
        <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-white/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-mint-300/30 blur-3xl" />
        <Link to="/" className="relative flex items-center gap-3">
          <img src="/buddy.svg" alt="StudyBuddy logo" className="h-11 w-11" />
          <span className="font-display text-2xl font-extrabold text-white">StudyBuddy</span>
        </Link>
        <div className="relative flex flex-col items-center text-center">
          <img src={buddyHero} alt="Buddy, the StudyBuddy robot, flying with books" className="w-64 max-w-full animate-float drop-shadow-2xl xl:w-80" />
          <h1 className="mt-6 max-w-md font-display text-3xl font-extrabold leading-tight text-white xl:text-4xl">
            Your friendly academic sidekick
          </h1>
          <p className="mt-3 max-w-md text-[15px] font-semibold leading-relaxed text-white/85">
            Meet Buddy — the little robot who plans your study sessions, tracks your progress and keeps exams from ever sneaking up on you.
          </p>
        </div>
        <ul className="relative space-y-3">
          {PERKS.map((p, i) => (
            <li key={i} className="flex items-center gap-3 text-sm font-bold text-white/90">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/20 backdrop-blur"><p.icon size={16} /></span>
              {p.text}
            </li>
          ))}
        </ul>
      </div>

      {/* Right: form panel */}
      <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10 sm:px-8 lg:min-h-0">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center justify-center gap-2 lg:hidden">
            <img src="/buddy.svg" alt="" className="h-10 w-10" />
            <span className="font-display text-xl font-extrabold text-primary-700">StudyBuddy</span>
          </div>
          <div className="card p-6 sm:p-8">
            <h2 className="font-display text-2xl font-extrabold text-ink">{title}</h2>
            <p className="mt-1.5 text-sm font-semibold text-muted">{subtitle}</p>
            <div className="mt-6">{children}</div>
          </div>
          {footer && <div className="mt-5 text-center text-sm font-semibold text-muted">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
