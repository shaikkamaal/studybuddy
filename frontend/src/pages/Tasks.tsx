import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ListTodo, Plus, Pencil, Trash2, Loader2, Search, AlarmClock, CheckCircle2, Circle,
} from 'lucide-react';
import { Modal, ConfirmDialog, Spinner, ErrorState, EmptyState, useToast } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { Task, Subject } from '../lib/types';
import { localISODate, priorityStyle, formatShort } from '../lib/format';

const CATEGORIES = [
  { id: 'assignment', label: 'Assignment' }, { id: 'revision', label: 'Revision' },
  { id: 'exam_prep', label: 'Exam prep' }, { id: 'project', label: 'Project' },
  { id: 'reading', label: 'Reading' }, { id: 'personal', label: 'Personal study' },
] as const;
const catLabel = (c: string) => CATEGORIES.find((x) => x.id === c)?.label ?? c;

interface TaskForm {
  id?: string; title: string; description: string; subject_id: string;
  category: Task['category']; due_date: string; priority: Task['priority']; estimated_minutes: number;
}
const emptyForm = (): TaskForm => ({ title: '', description: '', subject_id: '', category: 'assignment', due_date: '', priority: 'medium', estimated_minutes: 45 });

export default function Tasks() {
  const toast = useToast();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'pending' | 'done' | 'overdue'>('pending');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [sort, setSort] = useState('due');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<TaskForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Task | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams({ sort });
      if (tab === 'done') params.set('status', 'done');
      if (tab === 'pending') params.set('status', 'pending');
      if (tab === 'overdue') params.set('overdue', '1');
      if (subjectFilter) params.set('subject_id', subjectFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      const [rows, subs] = await Promise.all([api<Task[]>(`/tasks?${params}`), api<Subject[]>('/subjects')]);
      setTasks(rows); setSubjects(subs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load tasks.');
    } finally {
      setLoading(false);
    }
  }, [tab, subjectFilter, priorityFilter, sort]);
  useEffect(() => { void load(); }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? tasks.filter((t) => t.title.toLowerCase().includes(q) || (t.description ?? '').toLowerCase().includes(q)) : tasks;
  }, [tasks, query]);

  const toggle = async (t: Task) => {
    const next = t.status === 'done' ? 'pending' : 'done';
    setTasks((rows) => rows.filter((r) => r.id !== t.id)); // belongs to current tab
    try {
      const res = await api<Task>(`/tasks/${t.id}`, { method: 'PUT', body: { status: next } });
      toast('success', next === 'done' ? 'Task complete! ✓' : 'Task moved back to pending.');
      void res;
      await load();
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not update task.');
      await load();
    }
  };
  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const body = { ...form, subject_id: form.subject_id || null, due_date: form.due_date || null };
      if (form.id) await api(`/tasks/${form.id}`, { method: 'PUT', body });
      else await api('/tasks', { method: 'POST', body });
      toast('success', form.id ? 'Task updated.' : 'Task added — Buddy will work it into your plan.');
      setForm(null);
      await load();
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not save task.');
    } finally {
      setSaving(false);
    }
  };
  const remove = async (t: Task) => {
    try { await api(`/tasks/${t.id}`, { method: 'DELETE' }); toast('success', 'Task deleted.'); await load(); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not delete task.'); }
  };

  const today = localISODate();
  if (loading && tasks.length === 0) return <div className="flex justify-center py-24"><Spinner className="h-10 w-10" /></div>;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-extrabold text-ink"><ListTodo className="text-mint-500" size={26} /> Tasks & Assignments</h1>
          <p className="mt-0.5 text-xs font-semibold text-muted">Everything you owe — with deadlines Buddy plans around.</p>
        </div>
        <button className="btn-primary !py-2 text-sm" onClick={() => setForm(emptyForm())}><Plus size={17} /> New task</button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-2xl border border-primary-100 bg-white p-1" role="tablist" aria-label="Task status">
          {([['pending', 'Pending'], ['overdue', 'Overdue'], ['done', 'Done']] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`rounded-xl px-4 py-1.5 text-sm font-extrabold transition ${tab === id ? 'bg-primary-500 text-white shadow-card' : 'text-muted hover:text-ink'}`}>{label}</button>
          ))}
        </div>
        <select className="input w-auto !py-2 text-sm" value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)} aria-label="Filter by subject">
          <option value="">All subjects</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select className="input w-auto !py-2 text-sm" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} aria-label="Filter by priority">
          <option value="">All priorities</option>
          <option value="high">High priority</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <select className="input w-auto !py-2 text-sm" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort tasks">
          <option value="due">Sort: Deadline</option>
          <option value="priority">Sort: Priority</option>
          <option value="created">Sort: Newest</option>
        </select>
        <label className="relative ml-auto min-w-[160px] flex-1 sm:flex-none">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input !py-2 pl-9 text-sm" placeholder="Search tasks…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search tasks" />
        </label>
      </div>

      {/* List */}
      {visible.length === 0
        ? <EmptyState icon={<CheckCircle2 size={42} />} title={tab === 'done' ? 'Nothing completed yet' : 'All clear!'} subtitle={tab === 'done' ? 'Finished tasks will collect here.' : 'No matching tasks. Add one, or celebrate the clean slate.'} action={tab !== 'done' && <button className="btn-primary" onClick={() => setForm(emptyForm())}><Plus size={17} /> New task</button>} />
        : <ul className="space-y-2">
            {visible.map((t) => {
              const overdue = t.status === 'pending' && t.due_date && t.due_date < today;
              return (
                <li key={t.id} className={`card flex items-center gap-3 px-4 py-3 ${overdue ? '!border-rose-200' : ''}`}>
                  <button onClick={() => void toggle(t)} className="shrink-0 text-primary-300 transition hover:scale-110 hover:text-mint-500" aria-label={t.status === 'done' ? 'Mark pending' : 'Mark done'}>
                    {t.status === 'done' ? <CheckCircle2 size={23} className="text-mint-500" /> : <Circle size={23} />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className={`text-sm font-extrabold ${t.status === 'done' ? 'text-muted line-through' : 'text-ink'}`}>{t.title}</p>
                      <span className={`chip ${priorityStyle(t.priority)}`}>{t.priority}</span>
                      <span className="chip bg-primary-50 text-muted">{catLabel(t.category)}</span>
                    </div>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11px] font-semibold text-muted">
                      {t.subject_name && <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: t.subject_color ?? '#9db9fb' }} />{t.subject_name}</span>}
                      <span>~{t.estimated_minutes} min</span>
                      {t.due_date && <span className={`flex items-center gap-1 ${overdue ? 'font-extrabold text-rose-600' : ''}`}><AlarmClock size={12} />{overdue ? `Overdue — due ${formatShort(t.due_date)}` : `Due ${formatShort(t.due_date)}`}</span>}
                    </p>
                    {t.description && <p className="mt-1 line-clamp-1 text-[12px] font-medium text-muted">{t.description}</p>}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button className="icon-btn" onClick={() => setForm({ id: t.id, title: t.title, description: t.description, subject_id: t.subject_id ?? '', category: t.category, due_date: t.due_date ?? '', priority: t.priority, estimated_minutes: t.estimated_minutes })} aria-label="Edit task"><Pencil size={17} /></button>
                    <button className="icon-btn hover:!bg-rose-50 hover:!text-rose-500" onClick={() => setConfirmDelete(t)} aria-label="Delete task"><Trash2 size={17} /></button>
                  </div>
                </li>
              );
            })}
          </ul>}

      {confirmDelete && <ConfirmDialog title="Delete task?" message={`"${confirmDelete.title}" will be permanently deleted.`} confirmLabel="Delete" danger onClose={() => setConfirmDelete(null)} onConfirm={() => void remove(confirmDelete)} />}

      {/* Form modal */}
      {form && (
        <Modal title={form.id ? 'Edit task' : 'New task'} onClose={() => setForm(null)}>
          <div className="space-y-4">
            <div><label className="label" htmlFor="t-title">Title</label><input id="t-title" autoFocus className="input" placeholder="e.g. Submit chemistry lab record" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div><label className="label" htmlFor="t-desc">Details <span className="text-muted">(optional)</span></label><textarea id="t-desc" className="input min-h-[60px]" placeholder="Instructions, links, chapters…" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="t-subject">Subject</label>
                <select id="t-subject" className="input" value={form.subject_id} onChange={(e) => setForm({ ...form, subject_id: e.target.value })}>
                  <option value="">— No subject —</option>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="t-cat">Category</label>
                <select id="t-cat" className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as Task['category'] })}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="t-due">Due date</label><input id="t-due" type="date" className="input" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></div>
              <div><label className="label" htmlFor="t-est">Estimated time</label>
                <select id="t-est" className="input" value={form.estimated_minutes} onChange={(e) => setForm({ ...form, estimated_minutes: Number(e.target.value) })}>
                  {[15, 25, 30, 45, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </div>
            </div>
            <div>
              <span className="label">Priority</span>
              <div className="flex gap-2" role="radiogroup" aria-label="Priority">
                {(['low', 'medium', 'high'] as const).map((p) => (
                  <button key={p} role="radio" aria-checked={form.priority === p} onClick={() => setForm({ ...form, priority: p })}
                    className={`chip !px-4 !py-2 capitalize transition ${form.priority === p ? priorityStyle(p) + ' ring-2 ring-ink/15' : 'bg-primary-50 text-muted'}`}>{p}</button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button className="btn-ghost" onClick={() => setForm(null)}>Cancel</button>
              <button className="btn-primary" disabled={saving || !form.title.trim()} onClick={() => void save()}>{saving ? <Loader2 className="animate-spin" size={18} /> : form.id ? 'Save changes' : 'Add task'}</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
