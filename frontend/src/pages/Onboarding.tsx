import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, ChevronLeft, Loader2, Sparkles, GraduationCap, Building2, Clock3, Trash2, Rocket } from 'lucide-react';
import Buddy from '../components/Buddy';
import { useAuth } from '../context/AuthContext';
import { FullPageSpinner, useToast } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { Subject } from '../lib/types';

const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year', 'Postgraduate'];
const SEMESTERS = ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8'];
const TIMES = [
  { id: 'morning', label: 'Morning', hint: '6–10 AM', icon: '🌅' },
  { id: 'afternoon', label: 'Afternoon', hint: '1–5 PM', icon: '☀️' },
  { id: 'evening', label: 'Evening', hint: '5:30–10 PM', icon: '🌆' },
  { id: 'night', label: 'Night owl', hint: '8–11 PM', icon: '🌙' },
] as const;
const SUBJECT_COLORS = ['#5B8DEF', '#8B7CF8', '#2FBF8F', '#F59E0B', '#F43F5E', '#06B6D4', '#84CC16', '#EC4899'];

export default function Onboarding() {
  const { user, profile, loading, refresh } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  type PreferredTime = 'morning' | 'afternoon' | 'evening' | 'night';
  const [form, setForm] = useState({ college: '', degree: '', year: YEARS[0], semester: SEMESTERS[0], daily_hours: 2, preferred_time: 'evening' as PreferredTime });
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectDraft, setSubjectDraft] = useState({ name: '', difficulty: 3, understanding: 3 });
  const [addingSubject, setAddingSubject] = useState(false);

  useEffect(() => {
    if (profile) setForm((f) => ({ ...f, college: profile.college || f.college, degree: profile.degree || f.degree, year: profile.year || f.year, semester: profile.semester || f.semester, daily_hours: profile.daily_hours || f.daily_hours, preferred_time: profile.preferred_time || f.preferred_time }));
  }, [profile]);
  useEffect(() => { api<Subject[]>('/subjects').then(setSubjects).catch(() => undefined); }, []);
  const firstName = useMemo(() => user?.name?.split(' ')[0] ?? '', [user]);

  if (loading) return <FullPageSpinner />;
  if (!user) { navigate('/login', { replace: true }); return null; }

  const addSubject = async () => {
    if (!subjectDraft.name.trim()) return;
    setAddingSubject(true);
    try {
      const color = SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length];
      const created = await api<Subject>('/subjects', { method: 'POST', body: { name: subjectDraft.name.trim(), difficulty: subjectDraft.difficulty, understanding: subjectDraft.understanding, color } });
      setSubjects((s) => [...s, created]);
      setSubjectDraft({ name: '', difficulty: 3, understanding: 3 });
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not add subject.');
    } finally {
      setAddingSubject(false);
    }
  };
  const removeSubject = async (id: string) => {
    await api(`/subjects/${id}`, { method: 'DELETE' }).catch(() => undefined);
    setSubjects((s) => s.filter((x) => x.id !== id));
  };

  const finish = async () => {
    setSaving(true);
    try {
      await api('/profile', { method: 'PUT', body: { ...form, onboarding_completed: true } });
      await refresh();
      setStep(4);
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const dots = [0, 1, 2, 3].map((i) => (
    <div key={i} className={`h-2 rounded-full transition-all duration-300 ${step >= i && step < 4 ? 'w-8 bg-primary-400' : step >= 4 ? 'w-8 bg-mint-400' : 'w-2 bg-primary-100'}`} />
  ));

  const dotRow = (value: number, onChange: (v: number) => void, ariaLabel: string) => (
    <div className="flex gap-1.5" role="radiogroup" aria-label={ariaLabel}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange(n)}
          className={`h-7 w-7 rounded-full text-[11px] font-extrabold transition ${n <= value ? 'bg-primary-500 text-white' : 'bg-primary-100 text-primary-400 hover:bg-primary-200'}`}>
          {n}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-br from-primary-50 via-mist to-mint-50 px-4 py-8">
      <div className="w-full max-w-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2"><img src="/buddy.svg" alt="" className="h-9 w-9" /><span className="font-display font-extrabold text-primary-700">StudyBuddy</span></div>
          <div className="flex gap-1.5">{dots}</div>
        </div>

        <div className="card mt-5 overflow-hidden">
          {/* Step 0 — welcome */}
          {step === 0 && (
            <div className="flex flex-col items-center px-6 py-10 text-center sm:px-12">
              <Buddy size={150} mood="excited" className="animate-float" />
              <h1 className="mt-4 font-display text-2xl font-extrabold text-ink sm:text-3xl">Hi {firstName || 'there'}, I'm Buddy! 🤖</h1>
              <p className="mt-2 max-w-sm text-[15px] font-medium leading-relaxed text-muted">
                I'm your study companion. Answer a few quick questions and I'll build plans that fit your real timetable — no generic schedules, promise.
              </p>
              <button className="btn-primary mt-6 !px-8 !py-3 text-base" onClick={() => setStep(1)}>Let's go <ChevronRight size={19} /></button>
            </div>
          )}

          {/* Step 1 — college */}
          {step === 1 && (
            <div className="p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-100 text-primary-600"><Building2 size={22} /></span>
                <div><h2 className="font-display text-xl font-extrabold">Your college</h2><p className="text-xs font-semibold text-muted">Where are you studying?</p></div>
              </div>
              <div className="mt-5 space-y-4">
                <div><label className="label" htmlFor="college">College / University</label><input id="college" className="input" placeholder="e.g. Anna University, Chennai" value={form.college} onChange={(e) => setForm({ ...form, college: e.target.value })} autoFocus /></div>
                <div><label className="label" htmlFor="degree">Degree / Program</label><input id="degree" className="input" placeholder="e.g. B.Tech Computer Science" value={form.degree} onChange={(e) => setForm({ ...form, degree: e.target.value })} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label" htmlFor="year">Academic year</label><select id="year" className="input" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}>{YEARS.map((y) => <option key={y}>{y}</option>)}</select></div>
                  <div><label className="label" htmlFor="semester">Semester</label><select id="semester" className="input" value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })}>{SEMESTERS.map((s) => <option key={s}>{s}</option>)}</select></div>
                </div>
              </div>
              <WizardNav onBack={() => setStep(0)} onNext={() => setStep(2)} nextDisabled={form.college.trim().length < 2 || form.degree.trim().length < 2} />
            </div>
          )}

          {/* Step 2 — availability */}
          {step === 2 && (
            <div className="p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-mint-100 text-mint-600"><Clock3 size={22} /></span>
                <div><h2 className="font-display text-xl font-extrabold">Study availability</h2><p className="text-xs font-semibold text-muted">Be honest — realistic plans stick.</p></div>
              </div>
              <div className="mt-5">
                <span className="label">Daily study time available</span>
                <div className="flex flex-wrap items-center gap-3">
                  <input type="range" min={0.5} max={8} step={0.5} value={form.daily_hours} onChange={(e) => setForm({ ...form, daily_hours: Number(e.target.value) })} className="h-2 flex-1 accent-primary-500" aria-label="Daily study hours" />
                  <span className="w-14 rounded-xl bg-primary-50 py-1.5 text-center font-display text-lg font-extrabold text-primary-700">{form.daily_hours}h</span>
                </div>
                <p className="mt-1.5 text-[11px] font-semibold text-muted">Includes self-study outside class. You can change this anytime.</p>
              </div>
              <div className="mt-5">
                <span className="label">Preferred study time</span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {TIMES.map((t) => (
                    <button key={t.id} type="button" onClick={() => setForm({ ...form, preferred_time: t.id })}
                      aria-pressed={form.preferred_time === t.id}
                      className={`flex flex-col items-center gap-1 rounded-2xl border-2 px-3 py-3 transition ${form.preferred_time === t.id ? 'border-primary-400 bg-primary-50 shadow-card' : 'border-primary-100 hover:border-primary-200'}`}>
                      <span className="text-2xl" aria-hidden>{t.icon}</span>
                      <span className="text-[12px] font-extrabold text-ink">{t.label}</span>
                      <span className="text-[10px] font-semibold text-muted">{t.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
              <WizardNav onBack={() => setStep(1)} onNext={() => setStep(3)} />
            </div>
          )}

          {/* Step 3 — subjects */}
          {step === 3 && (
            <div className="p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lavender-100 text-lavender-600"><GraduationCap size={22} /></span>
                <div><h2 className="font-display text-xl font-extrabold">Your subjects</h2><p className="text-xs font-semibold text-muted">Add a few now — you can add more anytime.</p></div>
              </div>
              <div className="mt-5 rounded-2xl border border-primary-100 bg-primary-50/40 p-4">
                <label className="label" htmlFor="subject-name">Subject name</label>
                <div className="flex gap-2">
                  <input id="subject-name" className="input" placeholder="e.g. Data Structures" value={subjectDraft.name} onChange={(e) => setSubjectDraft({ ...subjectDraft, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void addSubject())} />
                  <button className="btn-lavender shrink-0" onClick={() => void addSubject()} disabled={addingSubject || !subjectDraft.name.trim()}>
                    {addingSubject ? <Loader2 className="animate-spin" size={18} /> : 'Add'}
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div><span className="label">Difficulty <span className="text-muted">(1–5)</span></span>{dotRow(subjectDraft.difficulty, (v) => setSubjectDraft({ ...subjectDraft, difficulty: v }), 'Difficulty')}</div>
                  <div><span className="label">Understanding <span className="text-muted">(1–5)</span></span>{dotRow(subjectDraft.understanding, (v) => setSubjectDraft({ ...subjectDraft, understanding: v }), 'Understanding')}</div>
                </div>
              </div>
              <ul className="mt-4 max-h-44 space-y-2 overflow-y-auto nice-scroll">
                {subjects.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 rounded-2xl border border-primary-100 bg-white px-3 py-2">
                    <span className="h-3.5 w-3.5 rounded-full" style={{ background: s.color }} />
                    <span className="min-w-0 flex-1 truncate text-sm font-bold">{s.name}</span>
                    <span className="text-[10px] font-extrabold uppercase text-muted">Diff {s.difficulty}/5 · Know {s.understanding}/5</span>
                    <button onClick={() => void removeSubject(s.id)} className="rounded-lg p-1.5 text-muted hover:text-rose-500" aria-label={`Remove ${s.name}`}><Trash2 size={16} /></button>
                  </li>
                ))}
                {subjects.length === 0 && <li className="rounded-2xl border border-dashed border-primary-200 px-4 py-5 text-center text-xs font-semibold text-muted">No subjects yet — add at least one, or skip and add later.</li>}
              </ul>
              <div className="mt-5 flex items-center justify-between">
                <button className="text-sm font-extrabold text-muted hover:text-ink" onClick={() => void finish()}>Skip for now</button>
                <WizardNav bare onBack={() => setStep(2)} onNext={finish} busy={saving} nextLabel={<>Finish setup <Rocket size={17} /></>} />
              </div>
            </div>
          )}

          {/* Step 4 — done */}
          {step === 4 && (
            <div className="flex flex-col items-center px-6 py-10 text-center sm:px-12">
              <div className="relative">
                <Buddy size={150} mood="excited" />
                <Sparkles className="absolute -right-4 -top-2 text-amber-400" size={34} />
              </div>
              <h1 className="mt-4 font-display text-2xl font-extrabold text-ink sm:text-3xl">You're all set! 🎉</h1>
              <p className="mt-2 max-w-sm text-[15px] font-medium leading-relaxed text-muted">
                Your profile is ready. Head to the AI Planner and generate your first personalised study plan, or open your dashboard to see today at a glance.
              </p>
              <div className="mt-6 flex flex-col items-center gap-2 sm:flex-row">
                <button className="btn-primary !px-6 !py-3" onClick={() => navigate('/planner', { replace: true })}><Sparkles size={18} /> Generate my plan</button>
                <button className="btn-outline" onClick={() => navigate('/', { replace: true })}>Go to dashboard</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function WizardNav({ onBack, onNext, nextDisabled, busy, nextLabel, bare }: {
  onBack: () => void; onNext: () => void; nextDisabled?: boolean; busy?: boolean; nextLabel?: ReactNode; bare?: boolean;
}) {
  return (
    <div className={bare ? 'flex' : 'mt-6 flex items-center justify-between'}>
      <button className={`btn-ghost !px-3 ${bare ? 'invisible' : ''}`} onClick={onBack} aria-label="Back"><ChevronLeft size={18} /> Back</button>
      <button className="btn-primary" onClick={onNext} disabled={nextDisabled || busy}>
        {busy ? <Loader2 className="animate-spin" size={18} /> : (nextLabel ?? <>Continue <ChevronRight size={18} /></>)}
      </button>
    </div>
  );
}
