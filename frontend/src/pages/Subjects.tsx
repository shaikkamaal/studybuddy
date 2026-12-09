import { useCallback, useEffect, useState } from 'react';
import {
  GraduationCap, Plus, Pencil, Trash2, Loader2, BookOpenCheck, CalendarClock, NotebookPen,
} from 'lucide-react';
import { Modal, ConfirmDialog, Spinner, ErrorState, EmptyState, useToast } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { Subject, Examination } from '../lib/types';
import { daysUntil, formatShort } from '../lib/format';

const COLORS = ['#5B8DEF', '#8B7CF8', '#2FBF8F', '#F59E0B', '#F43F5E', '#06B6D4', '#84CC16', '#EC4899'];
const PREP: { id: Examination['prep_status']; label: string; style: string }[] = [
  { id: 'not_started', label: 'Not started', style: 'bg-rose-100 text-rose-700' },
  { id: 'in_progress', label: 'In progress', style: 'bg-amber-100 text-amber-800' },
  { id: 'almost_ready', label: 'Almost ready', style: 'bg-primary-100 text-primary-800' },
  { id: 'ready', label: 'Ready ✓', style: 'bg-mint-100 text-mint-700' },
];
const EXAM_TYPES = ['exam', 'test', 'quiz', 'midterm', 'final', 'practical', 'other'] as const;

export default function Subjects() {
  const toast = useToast();
  const [tab, setTab] = useState<'subjects' | 'exams'>('subjects');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subjectForm, setSubjectForm] = useState<Partial<Subject> | null>(null);
  const [examForm, setExamForm] = useState<Partial<Examination> | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'subject' | 'exam'; id: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, e] = await Promise.all([api<Subject[]>('/subjects'), api<Examination[]>('/examinations')]);
      setSubjects(s); setExams(e);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load subjects and exams.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const saveSubject = async () => {
    if (!subjectForm) return;
    setSaving(true);
    try {
      if (subjectForm.id) await api(`/subjects/${subjectForm.id}`, { method: 'PUT', body: subjectForm });
      else await api('/subjects', { method: 'POST', body: subjectForm });
      toast('success', subjectForm.id ? 'Subject updated.' : 'Subject added.');
      setSubjectForm(null);
      await load();
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not save subject.');
    } finally {
      setSaving(false);
    }
  };
  const saveExam = async () => {
    if (!examForm) return;
    setSaving(true);
    try {
      if (examForm.id) await api(`/examinations/${examForm.id}`, { method: 'PUT', body: examForm });
      else await api('/examinations', { method: 'POST', body: examForm });
      toast('success', examForm.id ? 'Exam updated.' : 'Exam added — I’ll fold it into your study plan.');
      setExamForm(null);
      await load();
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not save exam.');
    } finally {
      setSaving(false);
    }
  };
  const doDelete = async () => {
    if (!confirmDelete) return;
    try {
      await api(confirmDelete.kind === 'subject' ? `/subjects/${confirmDelete.id}` : `/examinations/${confirmDelete.id}`, { method: 'DELETE' });
      toast('success', `${confirmDelete.kind === 'subject' ? 'Subject' : 'Exam'} deleted.`);
      await load();
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not delete.');
    }
  };
  const setPrep = async (exam: Examination, prep_status: Examination['prep_status']) => {
    const prev = exams;
    setExams((xs) => xs.map((e) => (e.id === exam.id ? { ...e, prep_status } : e)));
    try { await api(`/examinations/${exam.id}`, { method: 'PUT', body: { prep_status } }); if (prep_status === 'ready') toast('success', 'Exam marked ready. You’ve got this! 🎓'); }
    catch (err) { setExams(prev); toast('error', err instanceof ApiError ? err.message : 'Could not update status.'); }
  };

  if (loading) return <div className="flex justify-center py-24"><Spinner className="h-10 w-10" /></div>;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-extrabold text-ink"><GraduationCap className="text-lavender-500" size={26} /> Subjects & Examinations</h1>
          <p className="mt-0.5 text-xs font-semibold text-muted">Honest self-assessment makes your AI plan dramatically smarter.</p>
        </div>
        <button className="btn-primary !py-2 text-sm" onClick={() => tab === 'subjects'
          ? setSubjectForm({ name: '', code: '', description: '', importance: 3, difficulty: 3, understanding: 3, color: COLORS[subjects.length % COLORS.length] })
          : setExamForm({ name: '', subject_id: subjects[0]?.id ?? null, exam_date: '', exam_type: 'exam', prep_status: 'not_started', notes: '' })}>
          <Plus size={17} /> Add {tab === 'subjects' ? 'subject' : 'exam'}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex w-full max-w-xs rounded-2xl border border-primary-100 bg-white p-1" role="tablist" aria-label="Subjects and examinations">
        {(['subjects', 'exams'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`flex-1 rounded-xl px-4 py-2 text-sm font-extrabold capitalize transition ${tab === t ? 'bg-primary-500 text-white shadow-card' : 'text-muted hover:text-ink'}`}>
            {t === 'subjects' ? `Subjects (${subjects.length})` : `Exams (${exams.length})`}
          </button>
        ))}
      </div>

      {/* Subjects grid */}
      {tab === 'subjects' && (
        subjects.length === 0
          ? <EmptyState icon={<BookOpenCheck size={42} />} title="No subjects yet" subtitle="Add the subjects you're studying this semester — with honest difficulty and understanding ratings." action={<button className="btn-primary" onClick={() => setSubjectForm({ name: '', code: '', description: '', importance: 3, difficulty: 3, understanding: 3, color: COLORS[0] })}><Plus size={17} /> Add your first subject</button>} />
          : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {subjects.map((s) => (
                <div key={s.id} className="card group flex flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="flex h-11 w-11 items-center justify-center rounded-2xl font-display text-base font-extrabold text-white" style={{ background: s.color }}>{s.name.trim()[0]?.toUpperCase()}</span>
                      <div className="min-w-0">
                        <p className="truncate font-display font-extrabold text-ink">{s.name}</p>
                        {s.code && <p className="text-[11px] font-bold uppercase tracking-wider text-muted">{s.code}</p>}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1 opacity-100 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                      <button className="icon-btn" onClick={() => setSubjectForm({ ...s })} aria-label="Edit subject"><Pencil size={17} /></button>
                      <button className="icon-btn hover:!bg-rose-50 hover:!text-rose-500" onClick={() => setConfirmDelete({ kind: 'subject', id: s.id, name: s.name })} aria-label="Delete subject"><Trash2 size={17} /></button>
                    </div>
                  </div>
                  {s.description && <p className="mt-3 line-clamp-2 text-[13px] font-medium text-muted">{s.description}</p>}
                  <div className="mt-4 space-y-2 text-[11px] font-bold text-muted">
                    <Meter label="Importance" value={s.importance} accent="bg-amber-400" />
                    <Meter label="Difficulty" value={s.difficulty} accent="bg-rose-400" />
                    <Meter label="Understanding" value={s.understanding} accent="bg-mint-500" />
                  </div>
                </div>
              ))}
            </div>
      )}

      {/* Exams list */}
      {tab === 'exams' && (
        exams.length === 0
          ? <EmptyState icon={<CalendarClock size={42} />} title="No exams scheduled" subtitle="Add your exams — Buddy will auto-schedule revision sessions ahead of them." action={<button className="btn-primary" onClick={() => setExamForm({ name: '', subject_id: subjects[0]?.id ?? null, exam_date: '', exam_type: 'exam', prep_status: 'not_started', notes: '' })}><Plus size={17} /> Add an exam</button>} />
          : <div className="space-y-3">
              {exams.map((e) => {
                const d = daysUntil(e.exam_date);
                const past = d < 0;
                const urgent = !past && d <= 7;
                return (
                  <div key={e.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
                    <div className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl ${urgent ? 'bg-rose-100' : 'bg-primary-50'}`}>
                      <span className="text-[10px] font-extrabold uppercase text-muted">{new Date(`${e.exam_date}T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</span>
                      <span className={`font-display text-2xl font-extrabold leading-none ${urgent ? 'text-rose-600' : 'text-primary-700'}`}>{new Date(`${e.exam_date}T00:00:00`).getDate()}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-display font-extrabold text-ink">{e.name}</p>
                        <span className="chip bg-primary-100 text-primary-800">{e.exam_type}</span>
                        <span className={`chip ${past ? 'bg-primary-100 text-muted' : urgent ? 'bg-rose-100 text-rose-700' : 'bg-mint-100 text-mint-700'}`}>{past ? 'Completed' : d === 0 ? 'Today!' : `${d}d left`}</span>
                      </div>
                      <p className="mt-0.5 text-xs font-semibold text-muted">{e.subject_name ?? 'General'} · {formatShort(e.exam_date)}{e.notes ? ` · ${e.notes}` : ''}</p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <NotebookPen size={14} className="text-muted" />
                        <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Prep</span>
                        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Preparation status for ${e.name}`}>
                          {PREP.map((p) => (
                            <button key={p.id} role="radio" aria-checked={e.prep_status === p.id} onClick={() => void setPrep(e, p.id)}
                              className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide transition ${e.prep_status === p.id ? p.style + ' ring-2 ring-ink/10' : 'bg-primary-50 text-muted hover:bg-primary-100'}`}>
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1 self-end sm:self-center">
                      <button className="icon-btn" onClick={() => setExamForm({ ...e })} aria-label="Edit exam"><Pencil size={18} /></button>
                      <button className="icon-btn hover:!bg-rose-50 hover:!text-rose-500" onClick={() => setConfirmDelete({ kind: 'exam', id: e.id, name: e.name })} aria-label="Delete exam"><Trash2 size={18} /></button>
                    </div>
                  </div>
                );
              })}
            </div>
      )}

      {/* Delete confirm */}
      {confirmDelete && <ConfirmDialog title={`Delete ${confirmDelete.kind}?`} message={`"${confirmDelete.name}" will be permanently deleted. This cannot be undone.`} confirmLabel="Delete" danger onClose={() => setConfirmDelete(null)} onConfirm={() => void doDelete()} />}

      {/* Subject form modal */}
      {subjectForm && (
        <Modal title={subjectForm.id ? 'Edit subject' : 'Add subject'} onClose={() => setSubjectForm(null)}>
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2"><label className="label" htmlFor="s-name">Name</label><input id="s-name" autoFocus className="input" placeholder="e.g. Organic Chemistry" value={subjectForm.name ?? ''} onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })} /></div>
              <div><label className="label" htmlFor="s-code">Code</label><input id="s-code" className="input" placeholder="CH102" value={subjectForm.code ?? ''} onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })} /></div>
            </div>
            <div><label className="label" htmlFor="s-desc">Description <span className="text-muted">(optional)</span></label><textarea id="s-desc" className="input min-h-[70px]" placeholder="What does this subject cover?" value={subjectForm.description ?? ''} onChange={(e) => setSubjectForm({ ...subjectForm, description: e.target.value })} /></div>
            <MeterPicker label="Importance" value={subjectForm.importance ?? 3} onChange={(v) => setSubjectForm({ ...subjectForm, importance: v })} />
            <MeterPicker label="Difficulty" value={subjectForm.difficulty ?? 3} onChange={(v) => setSubjectForm({ ...subjectForm, difficulty: v })} />
            <MeterPicker label="Your understanding" value={subjectForm.understanding ?? 3} onChange={(v) => setSubjectForm({ ...subjectForm, understanding: v })} />
            <div>
              <span className="label">Colour</span>
              <div className="flex flex-wrap gap-2">{COLORS.map((c) => (
                <button key={c} onClick={() => setSubjectForm({ ...subjectForm, color: c })} aria-label={`Colour ${c}`} aria-pressed={subjectForm.color === c}
                  className={`h-8 w-8 rounded-full transition ${subjectForm.color === c ? 'ring-4 ring-primary-200 scale-110' : 'hover:scale-110'}`} style={{ background: c }} />
              ))}</div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button className="btn-ghost" onClick={() => setSubjectForm(null)}>Cancel</button>
              <button className="btn-primary" disabled={saving || !(subjectForm.name ?? '').trim()} onClick={() => void saveSubject()}>{saving ? <Loader2 className="animate-spin" size={18} /> : 'Save subject'}</button>
            </div>
          </div>
        </Modal>
      )}

      {/* Exam form modal */}
      {examForm && (
        <Modal title={examForm.id ? 'Edit exam' : 'Add exam'} onClose={() => setExamForm(null)}>
          <div className="space-y-4">
            <div><label className="label" htmlFor="e-name">Exam name</label><input id="e-name" autoFocus className="input" placeholder="e.g. Linear Algebra — End Semester" value={examForm.name ?? ''} onChange={(e) => setExamForm({ ...examForm, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="e-subject">Subject</label>
                <select id="e-subject" className="input" value={examForm.subject_id ?? ''} onChange={(e) => setExamForm({ ...examForm, subject_id: e.target.value || null })}>
                  <option value="">— No subject —</option>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div><label className="label" htmlFor="e-type">Type</label><select id="e-type" className="input" value={examForm.exam_type} onChange={(e) => setExamForm({ ...examForm, exam_type: e.target.value as Examination['exam_type'] })}>{EXAM_TYPES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</select></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="e-date">Date</label><input id="e-date" type="date" className="input" value={examForm.exam_date ?? ''} onChange={(e) => setExamForm({ ...examForm, exam_date: e.target.value })} /></div>
              <div>
                <label className="label" htmlFor="e-prep">Preparation</label>
                <select id="e-prep" className="input" value={examForm.prep_status} onChange={(e) => setExamForm({ ...examForm, prep_status: e.target.value as Examination['prep_status'] })}>{PREP.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
              </div>
            </div>
            <div><label className="label" htmlFor="e-notes">Notes <span className="text-muted">(optional)</span></label><textarea id="e-notes" className="input min-h-[70px]" placeholder="Syllabus, chapters, question weights…" value={examForm.notes ?? ''} onChange={(e) => setExamForm({ ...examForm, notes: e.target.value })} /></div>
            <div className="flex justify-end gap-2 pt-1">
              <button className="btn-ghost" onClick={() => setExamForm(null)}>Cancel</button>
              <button className="btn-primary" disabled={saving || !(examForm.name ?? '').trim() || !examForm.exam_date} onClick={() => void saveExam()}>{saving ? <Loader2 className="animate-spin" size={18} /> : 'Save exam'}</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Meter({ label, value, accent }: { label: string; value: number; accent: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0">{label}</span>
      <div className="flex flex-1 gap-1">{[1, 2, 3, 4, 5].map((n) => <span key={n} className={`h-2.5 flex-1 rounded-full ${n <= value ? accent : 'bg-primary-100'}`} />)}</div>
      <span className="w-6 text-right font-extrabold text-ink">{value}</span>
    </div>
  );
}
function MeterPicker({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="label !mb-0">{label}</span>
      <div className="flex gap-1.5" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} role="radio" aria-checked={value === n} onClick={() => onChange(n)}
            className={`h-8 w-8 rounded-full text-[12px] font-extrabold transition ${n <= value ? 'bg-primary-500 text-white' : 'bg-primary-100 text-primary-400 hover:bg-primary-200'}`}>{n}</button>
        ))}
      </div>
    </div>
  );
}
