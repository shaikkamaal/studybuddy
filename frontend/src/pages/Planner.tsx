import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Sparkles, ChevronLeft, ChevronRight, Check, SkipForward, Pencil, Trash2, Plus, Loader2,
  Coffee, CalendarDays, Zap, Info,
} from 'lucide-react';
import Buddy from '../components/Buddy';
import { Modal, ConfirmDialog, Spinner, ErrorState, EmptyState, useToast } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { StudySession } from '../lib/types';
import { localISODate, formatShort, priorityStyle } from '../lib/format';

type Mode = 'day' | 'week';
interface PlansResponse { start: string; days: number; dates: { date: string; sessions: StudySession[] }[] }

export default function Planner() {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('day');
  const [anchor, setAnchor] = useState(() => localISODate());
  const [dates, setDates] = useState<{ date: string; sessions: StudySession[] }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [replacePrompt, setReplacePrompt] = useState<{ pending: number; start: string; days: number } | null>(null);
  const [editSession, setEditSession] = useState<StudySession | null>(null);
  const [editDraft, setEditDraft] = useState({ title: '', start_time: '', end_time: '', minutes: 25, priority: 'medium' as StudySession['priority'] });
  const [confirmDelete, setConfirmDelete] = useState<StudySession | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addDraft, setAddDraft] = useState({ title: '', start_time: '17:00', end_time: '17:45', priority: 'medium' as 'low' | 'medium' | 'high' });

  const load = useCallback(async (start: string, days: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<PlansResponse>(`/planner/plans?start=${start}&days=${days}`);
      setDates(res.dates);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your plan.');
    } finally {
      setLoading(false);
    }
  }, []);

  const weekStart = useMemo(() => {
    if (mode === 'day') return anchor;
    const d = new Date(`${anchor}T00:00:00`);
    const day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day);
    return localISODate(d);
  }, [mode, anchor]);
  const days = mode === 'day' ? 1 : 7;
  useEffect(() => { void load(weekStart, days); }, [load, weekStart, days]);

  const nav = (dir: number) => {
    const d = new Date(`${anchor}T00:00:00`);
    d.setDate(d.getDate() + dir * (mode === 'day' ? 1 : 7));
    setAnchor(localISODate(d));
  };

  const generate = async (confirm: boolean) => {
    setGenerating(true);
    try {
      const res = await api<{ created: number }>('/planner/generate', {
        method: 'POST',
        body: { start: mode === 'day' ? anchor : weekStart, days: mode === 'day' ? 1 : 7, confirm },
      });
      toast('success', res.created > 0 ? `Plan ready — ${res.created} session${res.created === 1 ? '' : 's'} scheduled around your classes.` : 'Plan generated, but there was nothing to schedule. Add tasks or exams first!');
      setReplacePrompt(null);
      await load(weekStart, days);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'PLAN_EXISTS') {
        const pending = (err.details as { pending?: number })?.pending ?? 0;
        setReplacePrompt({ pending, start: mode === 'day' ? anchor : weekStart, days: mode === 'day' ? 1 : 7 });
      } else {
        toast('error', err instanceof ApiError ? err.message : 'Could not generate plan.');
      }
    } finally {
      setGenerating(false);
    }
  };

  const mutate = async (id: string, action: 'complete' | 'skip' | 'delete') => {
    try {
      if (action === 'delete') {
        await api(`/planner/sessions/${id}`, { method: 'DELETE' });
        toast('success', 'Session removed.');
      } else {
        const res = await api<{ session: StudySession; achievements?: { title: string }[] }>(`/planner/sessions/${id}/${action}`, { method: 'POST' });
        res.achievements?.forEach((a) => toast('success', `Achievement unlocked: ${a.title}! 🏆`));
        if (action === 'complete') toast('success', 'Session complete. Momentum +1!');
      }
      await load(weekStart, days);
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Something went wrong.');
    }
  };

  const saveEdit = async () => {
    if (!editSession) return;
    try {
      await api(`/planner/sessions/${editSession.id}`, { method: 'PATCH', body: editDraft });
      toast('success', 'Session updated.');
      setEditSession(null);
      await load(weekStart, days);
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not update session.');
    }
  };
  const addSession = async () => {
    try {
      await api('/planner/sessions', { method: 'POST', body: { ...addDraft, session_date: mode === 'day' ? anchor : weekStart } });
      toast('success', 'Session added to your plan.');
      setAddOpen(false);
      await load(weekStart, days);
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not add session.');
    }
  };

  const total = dates.reduce((n, d) => n + d.sessions.filter((s) => s.status !== 'skipped').length, 0);
  const done = dates.reduce((n, d) => n + d.sessions.filter((s) => s.status === 'completed').length, 0);

  const rangeLabel = mode === 'day'
    ? new Date(`${anchor}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
    : `Week of ${new Date(`${weekStart}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  const isToday = mode === 'day' && anchor === localISODate();

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-extrabold text-ink"><Sparkles className="text-lavender-500" size={26} /> AI Study Planner</h1>
          <p className="mt-0.5 text-xs font-semibold text-muted">Deterministic scheduling around your classes, exams, deadlines and energy — powered by your real data.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-2xl border border-primary-100 bg-white p-1" role="tablist" aria-label="Planner range">
            {(['day', 'week'] as Mode[]).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                className={`rounded-xl px-4 py-1.5 text-sm font-extrabold capitalize transition ${mode === m ? 'bg-primary-500 text-white shadow-card' : 'text-muted hover:text-ink'}`}>{m}</button>
            ))}
          </div>
          <div className="flex items-center rounded-2xl border border-primary-100 bg-white">
            <button className="icon-btn" onClick={() => nav(-1)} aria-label="Previous"><ChevronLeft size={19} /></button>
            <button className="px-1 text-xs font-extrabold text-primary-700 hover:underline" onClick={() => setAnchor(localISODate())}>Today</button>
            <button className="icon-btn" onClick={() => nav(1)} aria-label="Next"><ChevronRight size={19} /></button>
          </div>
        </div>
      </div>

      {/* Sub-header: range + actions */}
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-100 text-primary-600"><CalendarDays size={22} /></span>
          <div>
            <p className="font-display font-extrabold text-ink">{rangeLabel}{isToday && ' · Today'}</p>
            {total > 0
              ? <p className="text-[11px] font-bold text-muted">{done}/{total} sessions completed{total - done > 0 && ` · ${total - done} to go`}</p>
              : <p className="text-[11px] font-bold text-muted">Nothing scheduled yet</p>}
          </div>
          {total > 0 && <ProgressRing done={done} total={total} />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-outline !py-2 text-sm" onClick={() => setAddOpen(true)}><Plus size={16} /> Add session</button>
          <button className="btn-primary !py-2 text-sm" disabled={generating} onClick={() => void generate(false)}>
            {generating ? <Loader2 className="animate-spin" size={17} /> : <><Zap size={16} /> {mode === 'day' ? 'Generate day plan' : 'Generate week plan'}</>}
          </button>
        </div>
      </div>

      {loading && <div className="flex justify-center py-20"><Spinner className="h-10 w-10" /></div>}
      {error && <ErrorState message={error} onRetry={() => void load(weekStart, days)} />}

      {/* Plans */}
      {!loading && !error && dates.map(({ date, sessions }) => (
        <section key={date} className="card overflow-hidden">
          {mode === 'week' && (
            <div className="flex items-center justify-between border-b border-primary-50 bg-primary-50/40 px-4 py-2">
              <p className="font-display text-sm font-extrabold text-primary-800">{new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}</p>
              <p className="text-[11px] font-bold text-muted">{sessions.filter((s) => s.status === 'completed').length}/{sessions.length} done</p>
            </div>
          )}
          <div className="divide-y divide-primary-50">
            {sessions.map((s) => (
              <SessionRow key={s.id} session={s} onComplete={() => void mutate(s.id, 'complete')} onSkip={() => void mutate(s.id, 'skip')}
                onEdit={() => { setEditSession(s); setEditDraft({ title: s.title, start_time: s.start_time, end_time: s.end_time, minutes: s.minutes, priority: s.priority }); }}
                onDelete={() => setConfirmDelete(s)} />
            ))}
            {sessions.length === 0 && (
              <div className="flex items-center gap-3 px-5 py-5 text-sm font-semibold text-muted">
                <Coffee size={18} className="shrink-0 text-amber-400" /> No sessions. Generate a plan, or enjoy the open day.
              </div>
            )}
          </div>
        </section>
      ))}

      {!loading && !error && total === 0 && (
        <EmptyState icon={<Buddy size={86} mood="thinking" />} title="No study plan here yet"
          subtitle="Press “Generate” and I’ll build a schedule from your exams, tasks, difficulty ratings and free hours — keeping every class untouched."
          action={<button className="btn-primary" disabled={generating} onClick={() => void generate(false)}>{generating ? <Loader2 className="animate-spin" size={18} /> : <><Sparkles size={17} /> Generate my plan</>}</button>} />
      )}

      {/* How the planner works */}
      <details className="card group p-4 text-[13px] font-semibold text-muted">
        <summary className="flex cursor-pointer items-center gap-2 font-extrabold text-ink"><Info size={16} className="text-primary-500" /> How Buddy schedules <span className="text-muted transition group-open:rotate-90">›</span></summary>
        <ul className="mt-3 grid gap-2 pl-1 sm:grid-cols-2">
          <li>• Never overlaps your classes or other sessions; respects your daily hours and preferred time of day.</li>
          <li>• Ranks work by exam urgency, deadline, difficulty, your confidence, subject importance and priority.</li>
          <li>• 25–45 minute sessions with 10-minute breaks; completed sessions are always preserved on re-plan.</li>
          <li>• Difficult, low-confidence subjects get extra slots. Finished tasks are not scheduled again.</li>
        </ul>
      </details>

      {/* Replace confirmation */}
      {replacePrompt && (
        <ConfirmDialog title="Replace existing plan?" confirmLabel="Regenerate plan"
          message={`There ${replacePrompt.pending === 1 ? 'is' : 'are'} ${replacePrompt.pending} pending session(s) in this range. They will be replaced with a fresh schedule — completed sessions are kept no matter what.`}
          onClose={() => setReplacePrompt(null)}
          onConfirm={() => void generate(true)} />
      )}
      {confirmDelete && (
        <ConfirmDialog title="Remove session?" message={`"${confirmDelete.title}" (${formatShort(confirmDelete.session_date)} ${confirmDelete.start_time}) will be removed from your plan.`} confirmLabel="Remove" danger
          onClose={() => setConfirmDelete(null)} onConfirm={() => void mutate(confirmDelete.id, 'delete')} />
      )}

      {/* Edit session modal */}
      {editSession && (
        <Modal title="Edit session" onClose={() => setEditSession(null)}>
          <div className="space-y-4">
            <div><label className="label" htmlFor="edit-title">Title</label><input id="edit-title" className="input" value={editDraft.title} onChange={(e) => setEditDraft({ ...editDraft, title: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="edit-start">Start</label><input id="edit-start" type="time" className="input" value={editDraft.start_time} onChange={(e) => setEditDraft({ ...editDraft, start_time: e.target.value })} /></div>
              <div><label className="label" htmlFor="edit-end">End</label><input id="edit-end" type="time" className="input" value={editDraft.end_time} onChange={(e) => setEditDraft({ ...editDraft, end_time: e.target.value })} /></div>
            </div>
            <div>
              <span className="label">Quick duration</span>
              <div className="flex flex-wrap gap-2">
                {[15, 25, 45, 60].map((m) => {
                  const target = addMinutesTo(editDraft.start_time, m);
                  return <button key={m} className={`btn-ghost !px-3 !py-1.5 text-xs ${editDraft.minutes === m ? '!bg-primary-100 ring-2 ring-primary-300' : ''}`} onClick={() => setEditDraft({ ...editDraft, minutes: m, end_time: target })}>{m} min</button>;
                })}
              </div>
            </div>
            <div>
              <span className="label">Priority</span>
              <div className="flex gap-2">{(['low', 'medium', 'high'] as const).map((p) => (
                <button key={p} onClick={() => setEditDraft({ ...editDraft, priority: p })} className={`chip !px-4 !py-1.5 capitalize transition ${editDraft.priority === p ? 'bg-primary-500 text-white' : 'bg-primary-50 text-muted'}`}>{p}</button>
              ))}</div>
            </div>
            <p className="rounded-xl bg-primary-50 px-3 py-2 text-[11px] font-semibold text-muted">Why this slot: {editSession.reason || 'Manually placed'}</p>
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setEditSession(null)}>Cancel</button>
              <button className="btn-primary" onClick={() => void saveEdit()}>Save changes</button>
            </div>
          </div>
        </Modal>
      )}

      {/* Add session modal */}
      {addOpen && (
        <Modal title="Add a session" onClose={() => setAddOpen(false)}>
          <div className="space-y-4">
            <div><label className="label" htmlFor="add-title">What will you study?</label><input id="add-title" autoFocus className="input" placeholder="e.g. Chemistry — organic reactions" value={addDraft.title} onChange={(e) => setAddDraft({ ...addDraft, title: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="add-start">Start</label><input id="add-start" type="time" className="input" value={addDraft.start_time} onChange={(e) => setAddDraft({ ...addDraft, start_time: e.target.value })} /></div>
              <div><label className="label" htmlFor="add-end">End</label><input id="add-end" type="time" className="input" value={addDraft.end_time} onChange={(e) => setAddDraft({ ...addDraft, end_time: e.target.value })} /></div>
            </div>
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setAddOpen(false)}>Cancel</button>
              <button className="btn-primary" disabled={!addDraft.title.trim()} onClick={() => void addSession()}>Add session</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

const addMinutesTo = (hhmm: string, mins: number) => {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.min(h * 60 + m + mins, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

function ProgressRing({ done, total }: { done: number; total: number }) {
  const pct = total === 0 ? 0 : done / total;
  const r = 17, c = 2 * Math.PI * r;
  return (
    <svg width="48" height="48" viewBox="0 0 48 48" role="img" aria-label={`${Math.round(pct * 100)}% of sessions completed`}>
      <circle cx="24" cy="24" r={r} stroke="#e0eaff" strokeWidth="6" fill="none" />
      <circle cx="24" cy="24" r={r} stroke="#2fbf8f" strokeWidth="6" fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} transform="rotate(-90 24 24)" className="transition-all duration-500" />
      <text x="24" y="28" textAnchor="middle" fontSize="11" fontWeight="800" fill="#232c4a">{Math.round(pct * 100)}%</text>
    </svg>
  );
}

function SessionRow({ session, onComplete, onSkip, onEdit, onDelete }: {
  session: StudySession;
  onComplete: () => void; onSkip: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const done = session.status === 'completed';
  const skipped = session.status === 'skipped';
  return (
    <div className={`flex items-start gap-3 px-4 py-3 transition sm:items-center ${done ? 'bg-mint-50/50' : ''} ${skipped ? 'opacity-55' : ''}`}>
      <div className="w-14 shrink-0 pt-0.5 text-center sm:pt-0">
        <p className="font-display text-[13px] font-extrabold text-ink">{session.start_time}</p>
        <p className="text-[10px] font-bold text-muted">{session.end_time}</p>
      </div>
      {session.subject_color && <span className="mt-1.5 h-10 w-1.5 shrink-0 rounded-full sm:mt-0" style={{ background: session.subject_color }} />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className={`text-sm font-extrabold ${done ? 'text-mint-700 line-through' : 'text-ink'}`}>{session.title}</p>
          <span className={`chip ${priorityStyle(session.priority)}`}>{session.priority}</span>
          {session.subject_name && <span className="text-[10px] font-bold uppercase tracking-wide text-muted">{session.subject_name}</span>}
          {skipped && <span className="chip bg-primary-100 text-muted">skipped</span>}
        </div>
        {session.reason && !done && <p className="mt-0.5 line-clamp-1 text-[11px] font-semibold text-muted" title={session.reason}><Zap size={10} className="inline text-amber-400" /> {session.reason}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {!done && !skipped && (
          <>
            <button onClick={onComplete} className="icon-btn text-mint-600 hover:!bg-mint-50" title="Mark complete" aria-label="Mark complete"><Check size={19} strokeWidth={3} /></button>
            <button onClick={onSkip} className="icon-btn" title="Skip session" aria-label="Skip session"><SkipForward size={18} /></button>
            <button onClick={onEdit} className="icon-btn" title="Edit session" aria-label="Edit session"><Pencil size={17} /></button>
          </>
        )}
        {!done && <button onClick={onDelete} className="icon-btn hover:!bg-rose-50 hover:!text-rose-500" title="Remove session" aria-label="Remove session"><Trash2 size={17} /></button>}
      </div>
    </div>
  );
}
