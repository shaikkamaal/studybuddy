import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate, Navigate } from 'react-router-dom';
import {
  Home, CalendarDays, Sparkles, LineChart, User, Bell, MessageCircle, Timer,
  BookOpenCheck, ListTodo, LogOut, Menu, X, GraduationCap,
} from 'lucide-react';
import Buddy from './Buddy';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';
import { FullPageSpinner } from './ui';

const MAIN = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/timetable', label: 'Timetable', icon: CalendarDays },
  { to: '/planner', label: 'AI Planner', icon: Sparkles },
  { to: '/progress', label: 'Progress', icon: LineChart },
];
const MANAGE = [
  { to: '/subjects', label: 'Subjects & Exams', icon: GraduationCap },
  { to: '/tasks', label: 'Tasks', icon: ListTodo },
];
const ASSIST = [
  { to: '/chat', label: 'Buddy AI Chat', icon: MessageCircle },
  { to: '/focus', label: 'Focus Timer', icon: Timer },
];
const BOTTOM_MOBILE = [MAIN[0], MAIN[1], MAIN[2], MAIN[3], { to: '/profile', label: 'Profile', icon: User }];

export default function Layout({ children }: { children: ReactNode }) {
  const { user, loading, onboardingCompleted, logout, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [unread, setUnread] = useState(0);

  // Onboarding gate: new students finish their profile first.
  const needsOnboarding = Boolean(user) && onboardingCompleted === false;

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const load = () => api<{ count: number }>('/notifications/unread-count').then((d) => { if (!cancelled) setUnread(d.count); }).catch(() => undefined);
    load();
    const t = window.setInterval(load, 60000);
    return () => { cancelled = true; window.clearInterval(t); };
  }, [user, location.pathname]);

  useEffect(() => { setDrawer(false); }, [location.pathname]);

  if (loading) return <FullPageSpinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (needsOnboarding && location.pathname !== '/onboarding') return <Navigate to="/onboarding" replace />;

  const name = user.name.split(' ')[0];
  const initials = user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const avatarUrl = profile?.avatar_file_id ? `/api/uploads/${profile.avatar_file_id}` : null;

  const NavItem = ({ to, label, icon: Icon, end }: { to: string; label: string; icon: typeof Home; end?: boolean }) => (
    <NavLink to={to} end={end} className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
      <Icon size={19} strokeWidth={2.1} />
      <span>{label}</span>
    </NavLink>
  );

  const SidebarBody = () => (
    <>
      <div className="flex items-center gap-2.5 px-2 pt-5">
        <Buddy size={46} mood="happy" />
        <div>
          <p className="font-display text-[19px] font-extrabold leading-none text-primary-700">StudyBuddy</p>
          <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Learn smart, live happy</p>
        </div>
      </div>
      <nav className="mt-6 flex-1 overflow-y-auto nice-scroll px-3 pb-4">
        <p className="px-3.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted/80">Menu</p>
        <div className="mt-1.5 space-y-1">{MAIN.map((i) => <NavItem key={i.to} {...i} />)}</div>
        <p className="mt-5 px-3.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted/80">Manage</p>
        <div className="mt-1.5 space-y-1">{MANAGE.map((i) => <NavItem key={i.to} {...i} />)}</div>
        <p className="mt-5 px-3.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted/80">Assist</p>
        <div className="mt-1.5 space-y-1">{ASSIST.map((i) => <NavItem key={i.to} {...i} />)}</div>
        <p className="mt-5 px-3.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted/80">You</p>
        <div className="mt-1.5 space-y-1">
          <NavLink to="/notifications" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
            <Bell size={19} strokeWidth={2.1} /><span>Notifications</span>
            {unread > 0 && <span className="ml-auto rounded-full bg-lavender-100 px-2 py-0.5 text-[11px] font-extrabold text-lavender-700">{unread}</span>}
          </NavLink>
          <NavItem to="/profile" label="Profile & Settings" icon={User} />
        </div>
      </nav>
      <div className="border-t border-primary-100 p-3">
        <div className="flex items-center gap-3 rounded-2xl bg-primary-50/60 p-2.5">
          {avatarUrl
            ? <img src={avatarUrl} alt="Your avatar" className="h-10 w-10 rounded-2xl object-cover" />
            : <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-lavender-200 font-display text-sm font-extrabold text-lavender-700">{initials}</div>}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-extrabold text-ink">{name}</p>
            <p className="truncate text-[11px] font-semibold text-muted">{user.email}</p>
          </div>
          <button onClick={() => void logout().then(() => navigate('/login', { replace: true }))} className="icon-btn" title="Log out" aria-label="Log out">
            <LogOut size={18} />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-dvh bg-mist">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-primary-100 bg-white lg:flex">
        <SidebarBody />
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-ink/45" onClick={() => setDrawer(false)} aria-label="Close menu" />
          <aside className="absolute inset-y-0 left-0 flex w-[280px] flex-col bg-white shadow-pop animate-slideUp">
            <div className="flex justify-end p-3"><button className="icon-btn" onClick={() => setDrawer(false)} aria-label="Close menu"><X size={22} /></button></div>
            <SidebarBody />
          </aside>
        </div>
      )}

      {/* Main column */}
      <div className="lg:pl-[248px]">
        {/* Top bar (mobile + desktop for notifications) */}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-primary-100 bg-white/85 px-4 py-2.5 backdrop-blur lg:justify-end">
          <button className="icon-btn lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><Menu size={22} /></button>
          <div className="flex items-center gap-2 lg:hidden">
            <BookOpenCheck size={18} className="text-primary-500" />
            <span className="font-display text-base font-extrabold text-primary-700">StudyBuddy</span>
          </div>
          <button onClick={() => navigate('/notifications')} className="icon-btn relative" aria-label="Notifications">
            <Bell size={21} />
            {unread > 0 && <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-lavender-500 text-[9px] font-extrabold text-white">{unread > 9 ? '9+' : unread}</span>}
          </button>
        </header>

        <main className="mx-auto w-full max-w-7xl p-4 pb-28 sm:p-6 sm:pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-primary-100 bg-white/95 backdrop-blur lg:hidden" aria-label="Primary">
        <div className="mx-auto grid max-w-lg grid-cols-5 px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
          {BOTTOM_MOBILE.map((item) => (
            <NavLink key={item.to} to={item.to} end={'end' in item ? (item as { end?: boolean }).end : undefined}
              className={({ isActive }) => `flex flex-col items-center gap-0.5 rounded-2xl px-1 py-1.5 text-[10px] font-extrabold transition ${isActive ? 'text-primary-600' : 'text-muted'}`}>
              <item.icon size={21} strokeWidth={2.1} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
