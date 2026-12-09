import { useEffect, useState, type ReactNode } from 'react';
import {
  BarChart, Bar, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  LineChart, Clock, CheckCircle2, Flame, Lightbulb, Sparkles, Trophy, Target, CalendarCheck2,
  type LucideIcon,
} from 'lucide-react';
import { Spinner, ErrorState } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { AnalyticsOverview, Achievement } from '../lib/types';
import { minutesToHM } from '../lib/format';

const ACH_ICONS: Record<string, LucideIcon> = {
  sparkles: Sparkles, flame: Flame, 'check-circle': CheckCircle2, timer: Clock, clock: Clock, 'calendar-check': CalendarCheck2, 'graduation-cap': Trophy,
};

export default function Progress() {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const [overview, ach] = await Promise.all([api<AnalyticsOverview>('/analytics/overview'), api<Achievement[]>('/achievements')]);
        setData(overview);
        setAchievements(ach);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Could not load your progress.');
      }
    };
    void load();
  }, []);

  if (error) return <ErrorState message={error} />;
  if (!data) return <div className="flex justify-center py-24"><Spinner className="h-10 w-10" /></div>;

  const { totals, daily, weekly, subjectWise, recommendations } = data;
  const chartDaily = daily.map((d) => ({ ...d, label: new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) }));
  const maxDaily = Math.max(...daily.map((d) => d.minutes), 30);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-extrabold text-ink"><LineChart size={26} className="text-mint-500" /> Progress & Analytics</h1>
          <p className="mt-0.5 text-xs font-semibold text-muted">Every number below comes straight from your stored sessions — nothing invented.</p>
        </div>
        <span className="chip bg-amber-100 !px-3 !py-1.5 text-[12px] text-amber-800"><Flame size={14} /> {totals.streak} day streak</span>
      </div>

      {/* Stat strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Total study time" value={minutesToHM(totals.total_minutes)} icon={<Clock size={17} className="text-primary-500" />} />
        <Stat label="Last 30 days" value={minutesToHM(totals.month_minutes)} icon={<CalendarCheck2 size={17} className="text-lavender-500" />} sub={`${totals.active_days_30}/30 active days`} />
        <Stat label="Sessions completed" value={String(totals.sessions_completed)} icon={<CheckCircle2 size={17} className="text-mint-500" />} />
        <Stat label="Task completion" value={`${totals.completion_rate}%`} icon={<Target size={17} className="text-amber-500" />} sub={`${totals.tasks_done} done · ${totals.tasks_pending} pending`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-5">
        {/* Weekly bar chart */}
        <section className="card p-5 xl:col-span-3" aria-label="Weekly study hours">
          <h2 className="font-display font-extrabold text-ink">Weekly study hours</h2>
          <p className="text-[11px] font-semibold text-muted">Includes Pomodoro focus + planner sessions</p>
          <div className="mt-3 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekly} margin={{ left: -8, right: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e6ebff" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} unit="m" />
                <Tooltip cursor={{ fill: '#eef3ff' }} contentStyle={{ borderRadius: 16, border: '1px solid #e0eaff', fontSize: 12, fontWeight: 700 }} />
                <Bar dataKey="minutes" name="Minutes" fill="#4f7df0" radius={[8, 8, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Subject distribution */}
        <section className="card p-5 xl:col-span-2" aria-label="Subject distribution">
          <h2 className="font-display font-extrabold text-ink">Where your time goes</h2>
          <p className="text-[11px] font-semibold text-muted">Subject-wise share of focused minutes</p>
          {subjectWise.length === 0 ? (
            <p className="mt-6 rounded-2xl border border-dashed border-primary-200 px-4 py-8 text-center text-xs font-semibold text-muted">Complete a session tagged with a subject and the chart will bloom.</p>
          ) : (
            <div className="mt-2 grid items-center gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={subjectWise} dataKey="minutes" nameKey="name" innerRadius={48} outerRadius={74} paddingAngle={3}>
                      {subjectWise.map((s) => <Cell key={s.name} fill={s.color} />)}
                    </Pie>
                    <Tooltip contentStyle={{ borderRadius: 16, border: '1px solid #e0eaff', fontSize: 12, fontWeight: 700 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-1.5">
                {subjectWise.map((s) => (
                  <li key={s.name} className="flex items-center gap-2 text-[11px] font-bold text-ink">
                    <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: s.color }} />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <span className="text-muted">{minutesToHM(s.minutes)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* Daily activity */}
      <section className="card p-5" aria-label="Daily activity">
        <h2 className="font-display font-extrabold text-ink">Daily activity — last 30 days</h2>
        <div className="mt-3 h-44">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartDaily} margin={{ left: -12, right: 4 }}>
              <defs>
                <linearGradient id="minGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2fbf8f" stopOpacity={0.55} />
                  <stop offset="100%" stopColor="#2fbf8f" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e6ebff" />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={4} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} unit="m" domain={[0, maxDaily]} />
              <Tooltip contentStyle={{ borderRadius: 16, border: '1px solid #e0eaff', fontSize: 12, fontWeight: 700 }} labelFormatter={(_, payload) => payload?.[0]?.payload?.date ?? ''} />
              <Area type="monotone" dataKey="minutes" name="Minutes" stroke="#1f9c71" strokeWidth={2.5} fill="url(#minGrad)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-5">
        {/* Recommendations */}
        <section className="card p-5 xl:col-span-3" aria-label="Recommendations">
          <h2 className="flex items-center gap-2 font-display font-extrabold text-ink"><Lightbulb size={19} className="text-amber-500" /> Buddy's honest take</h2>
          <ul className="mt-3 space-y-2.5">
            {recommendations.map((r, i) => (
              <li key={i} className="flex items-start gap-2.5 rounded-2xl bg-amber-50/70 px-4 py-3 text-[13px] font-semibold leading-snug text-amber-900">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-200 text-[10px] font-extrabold text-amber-900">{i + 1}</span>
                {r}
              </li>
            ))}
          </ul>
        </section>

        {/* Achievements */}
        <section className="card p-5 xl:col-span-2" aria-label="Achievements">
          <h2 className="flex items-center gap-2 font-display font-extrabold text-ink"><Trophy size={19} className="text-amber-400" /> Achievements</h2>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            {achievements.map((a) => {
              const Icon = ACH_ICONS[a.icon] ?? Trophy;
              return (
                <div key={a.id} title={a.description}
                  className={`flex flex-col items-center gap-1.5 rounded-2xl border px-3 py-4 text-center transition ${a.earned ? 'border-amber-200 bg-amber-50' : 'border-primary-100 bg-primary-50/30 opacity-60 grayscale'}`}>
                  <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${a.earned ? 'bg-amber-200 text-amber-700' : 'bg-primary-100 text-muted'}`}><Icon size={22} /></span>
                  <p className="text-[11px] font-extrabold leading-tight text-ink">{a.title}</p>
                  <p className="text-[9px] font-semibold leading-tight text-muted">{a.earned ? 'Unlocked 🎉' : a.description}</p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, icon, sub }: { label: string; value: string; icon: ReactNode; sub?: string }) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-2 text-muted">{icon}<p className="text-[10px] font-extrabold uppercase tracking-widest">{label}</p></div>
      <p className="mt-1.5 font-display text-2xl font-extrabold text-ink">{value}</p>
      {sub && <p className="text-[10px] font-bold text-muted">{sub}</p>}
    </div>
  );
}
