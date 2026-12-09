import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarClock, CheckCircle2, Circle, Clock, Flame, ListChecks, MapPin, ChevronRight,
  GraduationCap, ClipboardList, Send, Sparkles, Timer, BookOpenCheck,
} from 'lucide-react';
import Buddy from '../components/Buddy';
import { Spinner, ErrorState, useToast } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { DashboardData, StudySession } from '../lib/types';
import { greeting, localISODate, minutesToHM, priorityStyle, formatShort } from '../lib/format';

export default function Dashboard() {
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try { setData(await api<DashboardData>('/dashboard')); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Could not load your dashboard.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const completeSession = async (s: StudySession) => {
    try {
      const res = await api<{ session: StudySession; achievements: { title: string }[] }>(`/planner/sessions/${s.id}/complete`, { method: 'POST' });
      setData((d) => d && ({ ...d, plan: d.plan.map((p) => (p.id === s.id ? res.session : p)) }));
      res.achievements.forEach((a) => toast('success', `Achievement unlocked: ${a.title}! 🏆`));
      toast('success', 'Session complete — nice work!');
    } catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not update session.'); }
  };
  const completeTask = async (taskId: string) => {
    try {
      await api(`/tasks/${taskId}`, { method: 'PUT', body: { status: 'done' } });
      setData((d) => d && ({ ...d, tasks: d.tasks.filter((t) => t.id !== taskId), stats: { ...d.stats, tasks_done_total: d.stats.tasks_done_total + 1 } }));
      toast('success', 'Task done. One less thing on your mind.');
    } catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not update task.'); }
  };
  const askBuddy = () => { const p = prompt.trim(); navigate(p ? `/chat?prompt=${encodeURIComponent(p)}` : '/chat'); setPrompt(''); };

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return <div className="flex justify-center py-24"><Spinner className="h-10 w-10" /></div>;

  const hour = new Date().getHours();
  const firstName = data.user.name.split(' ')[0];
  const planDone = data.plan.filter((s) => s.status === 'completed').length;

  return (
    <div className="space-y-5">
      {/* Greeting header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink sm:text-3xl">{greeting(hour)}, {firstName}! 👋</h1>
          <p className="mt-1 text-sm font-semibold text-muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · Let's make today count.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip bg-amber-100 text-amber-800 !px-3 !py-1.5 text-[12px]" title="Study streak"><Flame size={14} /> {data.stats.streak} day streak</span>
          <span className="chip bg-primary-100 text-primary-800 !px-3 !py-1.5 text-[12px]" title="This week"><Clock size={14} /> {minutesToHM(data.stats.studied_minutes_week)} this week</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {/* Left column (2/3) */}
        <div className="space-y-5 xl:col-span-2">
          {/* Buddy assistant */}
          <section className="card relative overflow-hidden p-5 sm:p-6" aria-label="Buddy assistant">
            <div className="pointer-events-none absolute -right-8 -top-10 h-44 w-44 rounded-full bg-lavender-100 blur-3xl" />
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="shrink-0"><Buddy size={104} mood="happy" className="animate-float" /></div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-lavender-600">Buddy says</p>
                <p className="mt-1 text-[15px] font-semibold leading-snug text-ink">{data.buddy}</p>
                <form className="mt-3 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); askBuddy(); }}>
                  <input className="input !rounded-full !py-2 text-sm" placeholder="Ask Buddy anything…" value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Ask Buddy" />
                  <button type="submit" className="btn-lavender !rounded-full !p-2.5" aria-label="Send to Buddy AI"><Send size={17} /></button>
                </form>
              </div>
            </div>
          </section>

          {/* Today's schedule */}
          <section className="card p-5 sm:p-6" aria-label="Today's schedule">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink"><CalendarClock size={20} className="text-primary-500" /> Today's Schedule</h2>
              <Link to="/timetable" className="flex items-center gap-1 text-sm font-extrabold text-primary-600 hover:underline">Timetable <ChevronRight size={15} /></Link>
            </div>
            <div className="mt-3 divide-y divide-primary-50">
              {data.classes.map((c) => (
                <div key={c.id} className="flex items-center gap-3 py-3">
                  <div className="w-16 shrink-0 text-center">
                    <p className="font-display text-sm font-extrabold text-ink">{c.start_time}</p>
                    <p className="text-[10px] font-bold text-muted">{c.end_time}</p>
                  </div>
                  <span className="h-11 w-1.5 rounded-full" style={{ background: c.subject_color || '#5B8DEF' }} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-ink">{c.title}</p>
                    <p className="truncate text-xs font-semibold text-muted">{c.subject_name ? `${c.subject_name} · ` : ''}{c.location || 'Location TBD'}{c.teacher ? ` · ${c.teacher}` : ''}</p>
                  </div>
                  {c.location && <MapPin size={14} className="ml-auto shrink-0 text-muted" />}
                </div>
              ))}
              {data.classes.length === 0 && (
                <div className="py-6 text-center">
                  <p className="text-sm font-bold text-ink">No classes today 🎉</p>
                  <p className="mt-1 text-xs font-semibold text-muted">A golden slot for deep work. Add one to your plan?</p>
                </div>
              )}
            </div>
          </section>

          {/* Today's study plan */}
          <section className="card p-5 sm:p-6" aria-label="Today's study plan">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink"><BookOpenCheck size={20} className="text-mint-500" /> Today's Study Plan</h2>
              <div className="flex items-center gap-3">
                {data.plan.length > 0 && <span className="text-xs font-extrabold text-muted">{planDone}/{data.plan.length} done</span>}
                <Link to="/planner" className="flex items-center gap-1 text-sm font-extrabold text-primary-600 hover:underline">AI Planner <ChevronRight size={15} /></Link>
              </div>
            </div>
            <div className="mt-3 space-y-2">
              {data.plan.map((s) => {
                const done = s.status === 'completed';
                const skipped = s.status === 'skipped';
                return (
                  <div key={s.id} className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 transition ${done ? 'border-mint-200 bg-mint-50/60' : skipped ? 'border-primary-100 bg-primary-50/40 opacity-60' : 'border-primary-100 hover:border-primary-200'}`}>
                    <button onClick={() => !done && !skipped && void completeSession(s)} disabled={done || skipped}
                      className="shrink-0 text-mint-500 transition hover:scale-110 disabled:opacity-70" aria-label={done ? 'Completed' : 'Mark complete'}>
                      {done ? <CheckCircle2 size={22} /> : <Circle size={22} className="text-primary-300" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={`truncate text-sm font-extrabold ${done ? 'text-mint-700 line-through' : 'text-ink'}`}>{s.title}</p>
                      <p className="truncate text-[11px] font-semibold text-muted">{s.start_time}–{s.end_time} · {s.minutes} min{s.subject_name ? ` · ${s.subject_name}` : ''}</p>
                    </div>
                    {!done && !skipped && <span className={`chip ${priorityStyle(s.priority)}`}>{s.priority}</span>}
                    {skipped && <span className="chip bg-primary-100 text-muted">skipped</span>}
                  </div>
                );
              })}
              {data.plan.length === 0 && (
                <div className="rounded-2xl border border-dashed border-primary-200 px-4 py-6 text-center">
                  <p className="text-sm font-bold text-ink">No sessions planned for today</p>
                  <p className="mt-1 text-xs font-semibold text-muted">Let Buddy build a realistic schedule around your classes.</p>
                  <Link to="/planner" className="btn-primary mt-3 !py-2 text-sm"><Sparkles size={16} /> Generate my plan</Link>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right column (1/3) */}
        <div className="space-y-5">
          {/* Stats */}
          <section className="grid grid-cols-2 gap-3" aria-label="Study statistics">
            <StatCard icon={<Clock size={18} className="text-primary-500" />} label="Studied this week" value={minutesToHM(data.stats.studied_minutes_week)} />
            <StatCard icon={<CheckCircle2 size={18} className="text-mint-500" />} label="Sessions done" value={String(data.stats.sessions_completed_week)} />
            <StatCard icon={<ListChecks size={18} className="text-lavender-500" />} label="Tasks completed" value={String(data.stats.tasks_completed_week)} sub={`${data.stats.tasks_done_total}/${data.stats.tasks_total} all time`} />
            <StatCard icon={<Flame size={18} className="text-amber-500" />} label="Day streak" value={String(data.stats.streak)} />
          </section>

          {/* Upcoming exams */}
          <section className="card p-5" aria-label="Upcoming examinations">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-ink"><GraduationCap size={19} className="text-rose-400" /> Upcoming Exams</h2>
              <Link to="/subjects" className="flex items-center gap-1 text-xs font-extrabold text-primary-600 hover:underline">Manage <ChevronRight size={13} /></Link>
            </div>
            <div className="mt-3 space-y-2">
              {data.exams.map((e) => (
                <div key={e.id} className="flex items-center gap-3 rounded-2xl border border-primary-100 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-extrabold text-ink">{e.name}</p>
                    <p className="truncate text-[11px] font-semibold text-muted">{e.subject_name ?? 'General'} · {formatShort(e.exam_date)}</p>
                  </div>
                  <span className={`chip shrink-0 ${e.days_remaining <= 3 ? 'bg-rose-100 text-rose-700' : e.days_remaining <= 10 ? 'bg-amber-100 text-amber-800' : 'bg-primary-100 text-primary-700'}`}>
                    {e.days_remaining === 0 ? 'Today' : `${e.days_remaining}d`}
                  </span>
                </div>
              ))}
              {data.exams.length === 0 && <p className="rounded-2xl border border-dashed border-primary-200 px-4 py-5 text-center text-xs font-semibold text-muted">No exams coming up. Add one in Subjects & Exams to get a revision plan auto-scheduled.</p>}
            </div>
          </section>

          {/* Pending assignments */}
          <section className="card p-5" aria-label="Pending assignments">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-ink"><ClipboardList size={19} className="text-lavender-500" /> Pending Tasks</h2>
              <Link to="/tasks" className="flex items-center gap-1 text-xs font-extrabold text-primary-600 hover:underline">All tasks <ChevronRight size={13} /></Link>
            </div>
            <div className="mt-3 space-y-2">
              {data.tasks.map((t) => {
                const overdue = t.due_date && t.due_date < localISODate();
                return (
                  <div key={t.id} className="flex items-center gap-2.5 rounded-2xl border border-primary-100 px-3 py-2.5">
                    <button onClick={() => void completeTask(t.id)} className="shrink-0 text-primary-300 transition hover:scale-110 hover:text-mint-500" aria-label="Mark task done"><Circle size={20} /></button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-extrabold text-ink">{t.title}</p>
                      <p className={`truncate text-[11px] font-semibold ${overdue ? 'text-rose-600' : 'text-muted'}`}>{t.subject_name ?? 'General'}{t.due_date ? ` · ${overdue ? 'Overdue — was due ' : 'Due '}${formatShort(t.due_date)}` : ''}</p>
                    </div>
                    <span className={`chip shrink-0 ${priorityStyle(t.priority)}`}>{t.priority}</span>
                  </div>
                );
              })}
              {data.tasks.length === 0 && <p className="rounded-2xl border border-dashed border-primary-200 px-4 py-5 text-center text-xs font-semibold text-muted">Nothing pending — beautifully clear. ✨</p>}
            </div>
          </section>

          {/* Quick focus CTA */}
          <Link to="/focus" className="card flex items-center gap-4 p-5 transition hover:shadow-pop" aria-label="Open focus timer">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-mint-100 text-mint-600"><Timer size={24} /></span>
            <div className="min-w-0">
              <p className="font-display text-sm font-extrabold text-ink">Need to lock in?</p>
              <p className="text-xs font-semibold text-muted">Start a 25-minute Pomodoro with one tap.</p>
            </div>
            <ChevronRight size={18} className="ml-auto text-muted" />
          </Link>
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, sub }: { icon: ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="card flex flex-col gap-1.5 p-4">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-50">{icon}</div>
      <p className="font-display text-xl font-extrabold text-ink">{value}</p>
      <p className="text-[11px] font-bold leading-tight text-muted">{label}{sub && <span className="block font-semibold text-muted/80">{sub}</span>}</p>
    </div>
  );
}
