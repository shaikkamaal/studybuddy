import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Pause, RotateCcw, SkipForward, Coffee, Brain, Timer, ChevronDown, Flame, CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { Subject } from '../lib/types';
import { minutesToHM } from '../lib/format';

type Phase = 'focus' | 'short_break' | 'long_break';
const PHASE_META: Record<Phase, { label: string; tint: string; ring: string; chip: string }> = {
  focus: { label: 'Focus time', tint: 'text-primary-600', ring: '#4f7df0', chip: 'bg-primary-100 text-primary-700' },
  short_break: { label: 'Short break', tint: 'text-mint-600', ring: '#2fbf8f', chip: 'bg-mint-100 text-mint-700' },
  long_break: { label: 'Long break', tint: 'text-lavender-600', ring: '#8b7cf8', chip: 'bg-lavender-100 text-lavender-700' },
};

export default function Focus() {
  const { profile } = useAuth();
  const toast = useToast();
  const focusMin = profile?.focus_minutes ?? 25;
  const shortMin = profile?.short_break_minutes ?? 5;
  const longMin = profile?.long_break_minutes ?? 15;

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [summary, setSummary] = useState<{ minutes: number; count: number } | null>(null);
  const [recent, setRecent] = useState<{ id: string; label: string; minutes: number; created_at: string; subject_name: string | null; subject_color: string | null }[]>([]);
  const [phase, setPhase] = useState<Phase>('focus');
  const [running, setRunning] = useState(false);
  const [remaining, setRemaining] = useState(focusMin * 60);
  const [completedFocus, setCompletedFocus] = useState(0);
  const [subjectId, setSubjectId] = useState('');
  const [label, setLabel] = useState('');
  const endAtRef = useRef<number>(0);
  const intervalRef = useRef<number | null>(null);
  const totalForPhase = useMemo(() => (phase === 'focus' ? focusMin : phase === 'short_break' ? shortMin : longMin) * 60, [phase, focusMin, shortMin, longMin]);

  useEffect(() => {
    api<Subject[]>('/subjects').then(setSubjects).catch(() => undefined);
    api<{ total: { minutes: number; count: number } }>('/focus-sessions/summary').then((d) => setSummary(d.total)).catch(() => undefined);
    api<typeof recent>('/focus-sessions/recent').then(setRecent).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When phase changes while idle, reset the clock.
  useEffect(() => { if (!running) setRemaining(totalForPhase); }, [totalForPhase, running]);

  const chime = () => {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = freq;
        o.connect(g); g.connect(ctx.destination);
        const t0 = ctx.currentTime + i * 0.18;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
        o.start(t0); o.stop(t0 + 0.55);
      });
    } catch { /* audio not available — timer still works */ }
  };

  const stopTimer = () => {
    if (intervalRef.current) { window.clearInterval(intervalRef.current); intervalRef.current = null; }
  };
  const completePhase = async (finishedPhase: Phase) => {
    stopTimer();
    setRunning(false);
    chime();
    if (finishedPhase === 'focus') {
      const nextCount = completedFocus + 1;
      setCompletedFocus(nextCount);
      try {
        const subjectName = subjects.find((s) => s.id === subjectId)?.name;
        const res = await api<{ achievements: { title: string }[] }>('/focus-sessions', {
          method: 'POST',
          body: { minutes: focusMin, subject_id: subjectId || undefined, label: label.trim() || subjectName || 'Focus session' },
        });
        toast('success', `Focus session logged — ${focusMin} minutes of deep work. 🎯`);
        res.achievements.forEach((a) => toast('success', `Achievement unlocked: ${a.title}! 🏆`));
        api<{ total: { minutes: number; count: number } }>('/focus-sessions/summary').then((d) => setSummary(d.total)).catch(() => undefined);
        api<typeof recent>('/focus-sessions/recent').then(setRecent).catch(() => undefined);
      } catch (err) {
        toast('error', err instanceof ApiError ? err.message : 'Could not save the focus session.');
      }
      setPhase(nextCount % 4 === 0 ? 'long_break' : 'short_break');
    } else {
      toast('info', 'Break over — ready for another focus block?');
      setPhase('focus');
    }
  };

  // Timestamp-based ticker: survives tab throttling because we read Date.now().
  useEffect(() => {
    if (!running) return;
    endAtRef.current = Date.now() + remaining * 1000;
    intervalRef.current = window.setInterval(() => {
      const left = Math.max(0, Math.round((endAtRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) void completePhase(phase);
    }, 250);
    return stopTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  // Document title countdown — helpful when the tab is in the background.
  const prevTitle = useRef(document.title);
  useEffect(() => {
    if (running) {
      const m = Math.floor(remaining / 60), s = remaining % 60;
      document.title = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')} · ${phase === 'focus' ? 'Focus' : 'Break'} — StudyBuddy`;
    } else {
      document.title = prevTitle.current;
    }
    return () => { document.title = prevTitle.current; };
  }, [remaining, running, phase]);

  const toggleRun = () => setRunning((r) => !r);
  const reset = () => { stopTimer(); setRunning(false); setRemaining(totalForPhase); };
  const skip = () => { stopTimer(); setRunning(false); void completePhase(phase); };
  const switchPhase = (p: Phase) => { stopTimer(); setRunning(false); setPhase(p); };

  const pct = remaining / totalForPhase;
  const R = 96, C = 2 * Math.PI * R;
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');
  const meta = PHASE_META[phase];

  return (
    <div className="grid gap-5 xl:grid-cols-5">
      {/* Timer card */}
      <section className="card flex flex-col items-center p-6 sm:p-8 xl:col-span-3" aria-label="Focus timer">
        <h1 className="flex items-center gap-2 self-start font-display text-2xl font-extrabold text-ink"><Timer className="text-mint-500" size={26} /> Focus Timer</h1>
        <p className="mt-0.5 self-start text-xs font-semibold text-muted">Classic Pomodoro: deep work, then a real break. Sessions are saved to your progress automatically.</p>

        {/* Phase pills */}
        <div className="mt-5 flex gap-2" role="tablist" aria-label="Timer mode">
          {(['focus', 'short_break', 'long_break'] as Phase[]).map((p) => (
            <button key={p} role="tab" aria-selected={phase === p} onClick={() => switchPhase(p)}
              className={`rounded-full px-4 py-1.5 text-xs font-extrabold transition ${phase === p ? PHASE_META[p].chip + ' ring-2 ring-ink/10' : 'text-muted hover:bg-primary-50'}`}>
              {p === 'focus' ? `Focus · ${focusMin}m` : p === 'short_break' ? `Short break · ${shortMin}m` : `Long break · ${longMin}m`}
            </button>
          ))}
        </div>

        {/* Ring */}
        <div className="relative mt-5">
          <svg width="240" height="240" viewBox="0 0 240 240" className="sm:h-[264px] sm:w-[264px]" role="timer" aria-label={`${mm} minutes ${ss} seconds remaining`}>
            <circle cx="120" cy="120" r={R} stroke="#eef3ff" strokeWidth="17" fill="none" />
            <circle cx="120" cy="120" r={R} stroke={meta.ring} strokeWidth="17" fill="none" strokeLinecap="round"
              strokeDasharray={C} strokeDashoffset={C * (1 - pct)} transform="rotate(-90 120 120)" className="transition-[stroke-dashoffset] duration-300" />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className={`text-[10px] font-extrabold uppercase tracking-[0.22em] ${meta.tint}`}>{meta.label}</span>
            <span className="font-display text-6xl font-extrabold tabular-nums text-ink sm:text-7xl">{mm}:{ss}</span>
            <span className="mt-1 text-[10px] font-bold uppercase tracking-widest text-muted">{completedFocus % 4}/4 pomodoros</span>
          </div>
        </div>

        {/* Subject + label */}
        <div className="mt-5 grid w-full max-w-md grid-cols-1 gap-2 sm:grid-cols-5">
          <label className="relative sm:col-span-2">
            <select className="input w-full appearance-none !py-2.5 pr-9 text-sm" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} aria-label="Subject">
              <option value="">General focus</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
          </label>
          <input className="input !py-2.5 text-sm sm:col-span-3" placeholder="What are you working on? (optional)" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} aria-label="Session label" />
        </div>

        {/* Controls */}
        <div className="mt-5 flex items-center gap-3">
          <button className="icon-btn !h-12 !w-12" onClick={reset} aria-label="Reset timer" title="Reset"><RotateCcw size={22} /></button>
          <button onClick={toggleRun} aria-label={running ? 'Pause' : 'Start'}
            className="flex h-20 w-20 items-center justify-center rounded-full bg-primary-500 text-white shadow-pop transition hover:scale-105 hover:bg-primary-600 active:scale-95">
            {running ? <Pause size={32} fill="currentColor" /> : <Play size={32} fill="currentColor" className="ml-1" />}
          </button>
          <button className="icon-btn !h-12 !w-12" onClick={skip} aria-label="Skip to next phase" title="Skip"><SkipForward size={22} /></button>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold text-muted"><Coffee size={13} /> Timer keeps time by the clock — switching tabs won't make it drift.</p>
      </section>

      {/* Side column */}
      <div className="space-y-4 xl:col-span-2">
        <div className="grid grid-cols-2 gap-3">
          <div className="card p-4">
            <Flame size={18} className="text-amber-500" />
            <p className="mt-1.5 font-display text-2xl font-extrabold text-ink">{summary ? minutesToHM(summary.minutes) : '—'}</p>
            <p className="text-[11px] font-bold text-muted">Total focused time</p>
          </div>
          <div className="card p-4">
            <CheckCircle2 size={18} className="text-mint-500" />
            <p className="mt-1.5 font-display text-2xl font-extrabold text-ink">{summary?.count ?? '—'}</p>
            <p className="text-[11px] font-bold text-muted">Focus sessions logged</p>
          </div>
        </div>

        <div className="card p-5">
          <h2 className="flex items-center gap-2 font-display font-extrabold text-ink"><Brain size={19} className="text-lavender-500" /> Customise your rhythm</h2>
          <p className="mt-0.5 text-[11px] font-semibold text-muted">Durations come from your profile — change them in <span className="font-extrabold text-ink">Profile → Study preferences</span>.</p>
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
            {[['Focus', focusMin], ['Short break', shortMin], ['Long break', longMin]].map(([k, v]) => (
              <div key={k as string} className="rounded-2xl bg-primary-50/60 py-3">
                <dt className="text-[10px] font-extrabold uppercase tracking-widest text-muted">{k}</dt>
                <dd className="font-display text-xl font-extrabold text-ink">{v}<span className="text-xs">m</span></dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="card p-5">
          <h2 className="font-display font-extrabold text-ink">Recent focus sessions</h2>
          <div className="mt-2 max-h-56 space-y-2 overflow-y-auto nice-scroll">
            {recent.length === 0 && <p className="rounded-2xl border border-dashed border-primary-200 px-4 py-5 text-center text-xs font-semibold text-muted">No sessions yet — your first one is 25 minutes away.</p>}
            {recent.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-2xl border border-primary-50 px-3 py-2">
                <span className="h-8 w-1.5 rounded-full" style={{ background: r.subject_color || '#2fbf8f' }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-extrabold text-ink">{r.label || 'Focus session'}</p>
                  <p className="text-[10px] font-semibold text-muted">{new Date(r.created_at.replace(' ', 'T') + 'Z').toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{r.subject_name ? ` · ${r.subject_name}` : ''}</p>
                </div>
                <span className="chip bg-mint-100 text-mint-700">{r.minutes}m</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
