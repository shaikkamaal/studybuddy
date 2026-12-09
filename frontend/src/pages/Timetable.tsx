import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Plus, Upload, Pencil, Trash2, CalendarX2, X, Loader2,
  MapPin, User as UserIcon, AlertTriangle, Sparkles,
} from 'lucide-react';
import { Modal, ConfirmDialog, ErrorState, Spinner, useToast, EmptyState } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { TimetableEntry, TimetableException, Subject } from '../lib/types';
import { localISODate, WEEKDAYS } from '../lib/format';

const HOUR_H = 54;
const START_HOUR = 6, END_HOUR = 22;
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday-first display

interface Draft {
  title: string; day_of_week: number; start_time: string; end_time: string;
  subject_guess: string; location: string; teacher: string; uncertain: string[];
}
interface EntryForm {
  id: string | null; title: string; subject_id: string; day_of_week: number;
  start_time: string; end_time: string; location: string; teacher: string;
  recurrence: 'weekly' | 'once'; once_date: string; allow_overlap: boolean;
}
const emptyForm = (): EntryForm => ({
  id: null, title: '', subject_id: '', day_of_week: (new Date().getDay()), start_time: '09:00', end_time: '10:00',
  location: '', teacher: '', recurrence: 'weekly', once_date: localISODate(), allow_overlap: false,
});

export default function Timetable() {
  const toast = useToast();
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [exceptions, setExceptions] = useState<TimetableException[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [mobileDay, setMobileDay] = useState((new Date().getDay() + 6) % 7); // 0=Mon ... 6=Sun index into WEEK_ORDER
  const [form, setForm] = useState<EntryForm | null>(null);
  const [overlapConflict, setOverlapConflict] = useState<{ conflicts: { title: string }[] } | null>(null);
  const [details, setDetails] = useState<TimetableEntry | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<TimetableEntry | null>(null);
  const [saving, setSaving] = useState(false);

  // Upload / extraction state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [extractNote, setExtractNote] = useState<string | null>(null);
  const [savingDrafts, setSavingDrafts] = useState(false);
  const [draftConflicts, setDraftConflicts] = useState<{ conflicts: { title: string; conflict_with: string }[] } | null>(null);
  const [allowDraftOverlap, setAllowDraftOverlap] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [tt, subs] = await Promise.all([
        api<{ entries: TimetableEntry[]; exceptions: TimetableException[] }>('/timetable'),
        api<Subject[]>('/subjects'),
      ]);
      setEntries(tt.entries); setExceptions(tt.exceptions); setSubjects(subs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your timetable.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Week math (Monday-anchored)
  const weekDates = useMemo(() => {
    const now = new Date();
    const day = (now.getDay() + 6) % 7; // Monday = 0
    const monday = new Date(now); monday.setDate(now.getDate() - day + weekOffset * 7);
    return WEEK_ORDER.map((_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return d; });
  }, [weekOffset]);
  const weekLabel = `${weekDates[0].toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${weekDates[6].toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;

  const entriesFor = (jsWeekday: number, dateISO: string) => entries.filter((e) =>
    (e.recurrence === 'weekly' && e.day_of_week === jsWeekday) || (e.recurrence === 'once' && e.once_date === dateISO));
  const isCancelled = (entryId: string, dateISO: string) => exceptions.some((x) => x.entry_id === entryId && x.exception_date === dateISO);

  const openCreate = (jsWeekday?: number) => { setForm({ ...emptyForm(), day_of_week: jsWeekday ?? new Date().getDay() }); setOverlapConflict(null); };
  const openEdit = (e: TimetableEntry) => { setDetails(null); setForm({ id: e.id, title: e.title, subject_id: e.subject_id ?? '', day_of_week: e.day_of_week, start_time: e.start_time, end_time: e.end_time, location: e.location, teacher: e.teacher, recurrence: e.recurrence, once_date: e.once_date ?? localISODate(), allow_overlap: false }); };

  const saveEntry = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const body = { title: form.title, subject_id: form.subject_id || null, day_of_week: form.day_of_week, start_time: form.start_time, end_time: form.end_time, location: form.location, teacher: form.teacher, recurrence: form.recurrence, once_date: form.recurrence === 'once' ? form.once_date : null, allow_overlap: form.allow_overlap };
      if (form.id) await api(`/timetable/${form.id}`, { method: 'PUT', body });
      else await api('/timetable', { method: 'POST', body });
      toast('success', form.id ? 'Class updated.' : 'Class added.');
      setForm(null); setOverlapConflict(null);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'OVERLAP') {
        // Pull conflict details out of the message; offer explicit confirm.
        setOverlapConflict({ conflicts: [{ title: err.message }] });
      } else {
        toast('error', err instanceof ApiError ? err.message : 'Could not save class.');
      }
    } finally {
      setSaving(false);
    }
  };

  const deleteEntry = async (e: TimetableEntry) => {
    try { await api(`/timetable/${e.id}`, { method: 'DELETE' }); toast('success', 'Class removed.'); setDetails(null); await load(); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not delete class.'); }
  };
  const cancelDate = async (e: TimetableEntry) => {
    const date = localISODate();
    try { await api(`/timetable/${e.id}/cancel-date`, { method: 'POST', body: { date } }); toast('info', `"${e.title}" cancelled for today.`); setDetails(null); await load(); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not cancel class.'); }
  };

  // ---- Extraction flow -------------------------------------------------------
  const handleUpload = async (file: File) => {
    setExtracting(true); setExtractNote(null); setDrafts(null); setDraftConflicts(null); setAllowDraftOverlap(false);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api<{ uploadId: string; drafts: Draft[] }>('/timetable/extract', { method: 'POST', formData: fd });
      setDrafts(res.drafts.map((d) => ({ ...d, uncertain: d.uncertain || [] })));
      if (res.drafts.length === 0) setExtractNote('I couldn’t find any classes in that document. Try a clearer file, or add classes manually.');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AI_NOT_CONFIGURED') {
        setExtractNote(err.message);
      } else {
        setExtractNote(err instanceof ApiError ? err.message : 'Extraction failed. Try a different file.');
      }
    } finally {
      setExtracting(false);
    }
  };
  const updateDraft = (i: number, patch: Partial<Draft>) => setDrafts((ds) => ds?.map((d, idx) => (idx === i ? { ...d, uncertain: d.uncertain.filter((u) => !(u in patch)), ...patch } : d)) ?? null);
  const saveDrafts = async () => {
    if (!drafts) return;
    setSavingDrafts(true);
    try {
      const res = await api<{ saved: number }>('/timetable/bulk-save', {
        method: 'POST',
        body: { entries: drafts.map((d) => ({ title: d.title, day_of_week: d.day_of_week, start_time: d.start_time, end_time: d.end_time, location: d.location, teacher: d.teacher, recurrence: 'weekly' })), force: allowDraftOverlap },
      });
      toast('success', `Saved ${res.saved} class${res.saved === 1 ? '' : 'es'} to your timetable.`);
      setUploadOpen(false); setDrafts(null); setExtractNote(null);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'OVERLAP') {
        setDraftConflicts({ conflicts: (err.details as { conflicts?: { title: string; conflict_with: string }[] })?.conflicts ?? [] });
      } else {
        toast('error', err instanceof ApiError ? err.message : 'Could not save the timetable.');
      }
    } finally {
      setSavingDrafts(false);
    }
  };

  if (loading) return <div className="flex justify-center py-24"><Spinner className="h-10 w-10" /></div>;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  const todayIdx = (new Date().getDay() + 6) % 7;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink">Timetable</h1>
          <p className="text-xs font-semibold text-muted">{weekLabel} · Weekly recurring classes + one-time exceptions</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-2xl border border-primary-100 bg-white">
            <button className="icon-btn" onClick={() => setWeekOffset((w) => w - 1)} aria-label="Previous week"><ChevronLeft size={19} /></button>
            <button className="px-2 text-xs font-extrabold text-primary-700 hover:underline" onClick={() => setWeekOffset(0)}>Today</button>
            <button className="icon-btn" onClick={() => setWeekOffset((w) => w + 1)} aria-label="Next week"><ChevronRight size={19} /></button>
          </div>
          <button className="btn-outline !px-3 !py-2 text-sm" onClick={() => { setUploadOpen(true); setExtractNote(null); setDrafts(null); }}><Upload size={16} /> <span className="hidden sm:inline">Import file</span></button>
          <button className="btn-primary !px-3 !py-2 text-sm" onClick={() => openCreate()}><Plus size={17} /> <span className="hidden sm:inline">Add class</span></button>
        </div>
      </div>

      {/* Mobile: day switcher */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 md:hidden nice-scroll" role="tablist" aria-label="Day of week">
        {weekDates.map((d, i) => (
          <button key={i} role="tab" aria-selected={mobileDay === i} onClick={() => setMobileDay(i)}
            className={`flex min-w-[52px] flex-col items-center rounded-2xl border px-3 py-2 text-[11px] font-extrabold transition ${mobileDay === i ? 'border-primary-400 bg-primary-500 text-white shadow-card' : i === todayIdx ? 'border-primary-200 bg-primary-50 text-primary-700' : 'border-primary-100 bg-white text-muted'}`}>
            {d.toLocaleDateString(undefined, { weekday: 'short' })}
            <span className="font-display text-sm">{d.getDate()}</span>
          </button>
        ))}
      </div>

      {/* Desktop grid */}
      <div className="hidden overflow-hidden rounded-3xl border border-primary-100 bg-white md:block shadow-card">
        <div className="grid grid-cols-[64px_repeat(7,1fr)] border-b border-primary-100">
          <div />
          {weekDates.map((d, i) => (
            <button key={i} onClick={() => openCreate(WEEK_ORDER[i])} className="group border-l border-primary-50 px-2 py-3 text-center transition hover:bg-primary-50/60" title="Add class on this day">
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-muted group-hover:text-primary-600">{d.toLocaleDateString(undefined, { weekday: 'short' })}</p>
              <p className={`font-display text-base font-extrabold ${i === todayIdx && weekOffset === 0 ? 'text-primary-600' : 'text-ink'}`}>{d.getDate()}</p>
            </button>
          ))}
        </div>
        <div className="relative grid grid-cols-[64px_repeat(7,1fr)]" style={{ height: (END_HOUR - START_HOUR) * HOUR_H }}>
          {/* hour ruler */}
          <div className="relative">
            {Array.from({ length: END_HOUR - START_HOUR }, (_, h) => (
              <div key={h} className="absolute left-0 right-0 border-t border-primary-50 pr-2 text-right text-[10px] font-bold text-muted" style={{ top: h * HOUR_H }}>
                <span className="relative -top-1.5">{String(START_HOUR + h).padStart(2, '0')}:00</span>
              </div>
            ))}
          </div>
          {weekDates.map((d, i) => {
            const jsDay = WEEK_ORDER[i];
            const dateISO = localISODate(d);
            const dayEntries = entriesFor(jsDay, dateISO);
            return (
              <div key={i} className="relative border-l border-primary-50">
                {Array.from({ length: END_HOUR - START_HOUR }, (_, h) => <div key={h} className="absolute left-0 right-0 border-t border-dashed border-primary-50" style={{ top: (h + 1) * HOUR_H }} />)}
                {dayEntries.map((e) => {
                  const top = ((toMin(e.start_time) - START_HOUR * 60) / 60) * HOUR_H;
                  const height = Math.max(22, ((toMin(e.end_time) - toMin(e.start_time)) / 60) * HOUR_H - 2);
                  const cancelled = isCancelled(e.id, dateISO);
                  return (
                    <button key={`${e.id}-${dateISO}`} onClick={() => setDetails(e)}
                      className={`absolute inset-x-1 overflow-hidden rounded-xl border-l-4 p-1.5 text-left text-[10px] font-bold leading-tight text-white shadow-sm transition hover:brightness-105 ${cancelled ? 'opacity-40' : ''}`}
                      style={{ top, height, background: e.subject_color || '#5B8DEF', borderColor: 'rgba(0,0,0,0.18)' }}>
                      <span className="block truncate">{cancelled ? '✋ ' : ''}{e.title}</span>
                      <span className="block font-semibold text-white/85">{e.start_time}–{e.end_time}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile: agenda list */}
      <div className="space-y-2 md:hidden">
        {entriesFor(WEEK_ORDER[mobileDay], localISODate(weekDates[mobileDay])).map((e) => {
          const dateISO = localISODate(weekDates[mobileDay]);
          const cancelled = isCancelled(e.id, dateISO);
          return (
            <button key={e.id} onClick={() => setDetails(e)} className={`flex w-full items-center gap-3 rounded-2xl border border-primary-100 bg-white px-4 py-3 text-left shadow-sm ${cancelled ? 'opacity-50' : ''}`}>
              <span className="h-12 w-1.5 rounded-full" style={{ background: e.subject_color || '#5B8DEF' }} />
              <span className="w-20 shrink-0"><span className="block font-display text-sm font-extrabold">{e.start_time}</span><span className="block text-[10px] font-bold text-muted">{e.end_time}</span></span>
              <span className="min-w-0"><span className="block truncate text-sm font-extrabold text-ink">{cancelled ? 'Cancelled — ' : ''}{e.title}</span><span className="block truncate text-[11px] font-semibold text-muted">{e.location || e.subject_name || 'Class'}{e.teacher ? ` · ${e.teacher}` : ''}</span></span>
            </button>
          );
        })}
        {entriesFor(WEEK_ORDER[mobileDay], localISODate(weekDates[mobileDay])).length === 0 && (
          <EmptyState icon={<CalendarX2 size={40} />} title="No classes" subtitle="Tap below to add one for this day." action={<button className="btn-primary" onClick={() => openCreate(WEEK_ORDER[mobileDay])}><Plus size={17} /> Add class</button>} />
        )}
      </div>

      {/* Class details modal */}
      {details && (
        <Modal title={details.title} onClose={() => setDetails(null)}>
          <div className="space-y-2 text-sm font-semibold text-ink/90">
            <p><span className="text-muted">Subject:</span> {details.subject_name ?? 'Not linked'}</p>
            <p><span className="text-muted">When:</span> {WEEKDAYS[details.day_of_week]}{details.recurrence === 'once' && details.once_date ? ` (${details.once_date})` : ' · every week'} · {details.start_time}–{details.end_time}</p>
            {details.location && <p className="flex items-center gap-1.5"><MapPin size={15} className="text-muted" /> {details.location}</p>}
            {details.teacher && <p className="flex items-center gap-1.5"><UserIcon size={15} className="text-muted" /> {details.teacher}</p>}
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button className="btn-ghost text-sm" onClick={() => void cancelDate(details)}><CalendarX2 size={16} /> Cancel today</button>
            <button className="btn-ghost text-sm" onClick={() => openEdit(details)}><Pencil size={16} /> Edit</button>
            <button className="btn-danger text-sm" onClick={() => setConfirmDelete(details)}><Trash2 size={16} /> Delete</button>
          </div>
        </Modal>
      )}
      {confirmDelete && <ConfirmDialog title="Delete class?" message={`"${confirmDelete.title}" will be removed from your timetable permanently.`} confirmLabel="Delete" danger onClose={() => setConfirmDelete(null)} onConfirm={() => void deleteEntry(confirmDelete)} />}

      {/* Add/Edit modal */}
      {form && (
        <Modal title={form.id ? 'Edit class' : 'Add class'} onClose={() => setForm(null)}>
          <EntryFormView form={form} setForm={setForm} subjects={subjects} />
          {overlapConflict && (
            <div role="alert" className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-semibold text-amber-900">
              <p className="flex items-center gap-1.5 font-extrabold"><AlertTriangle size={15} /> Overlapping class</p>
              <p className="mt-1">{overlapConflict.conflicts[0]?.title}</p>
              <label className="mt-2 flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-amber-600" checked={form.allow_overlap} onChange={(e) => setForm({ ...form, allow_overlap: e.target.checked })} /> I understand — schedule it anyway</label>
            </div>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn-ghost" onClick={() => setForm(null)}>Cancel</button>
            <button className="btn-primary" disabled={saving || !form.title.trim() || form.start_time >= form.end_time} onClick={() => void saveEntry()}>
              {saving ? <Loader2 className="animate-spin" size={18} /> : form.id ? 'Save changes' : 'Add class'}
            </button>
          </div>
        </Modal>
      )}

      {/* Upload / extract modal */}
      {uploadOpen && (
        <Modal wide title="Import timetable from file" onClose={() => setUploadOpen(false)}>
          {!drafts && !extracting && (
            <>
              <p className="text-sm font-semibold text-muted">Upload a PDF or a photo/screenshot of your college timetable. Buddy AI will read it and pre-fill your classes — you review everything before anything is saved.</p>
              <label className="mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-primary-200 bg-primary-50/40 px-6 py-10 text-center transition hover:border-primary-400 hover:bg-primary-50">
                <Upload size={34} className="text-primary-400" />
                <span className="font-display font-extrabold text-ink">Choose PDF, PNG, JPG or WebP</span>
                <span className="text-xs font-semibold text-muted">Max 10 MB · scanned documents work best as photos</span>
                <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); }} />
              </label>
              {extractNote && (
                <div role="alert" className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-semibold text-amber-900">
                  <AlertTriangle size={17} className="mt-0.5 shrink-0" /> <span>{extractNote}</span>
                </div>
              )}
              <div className="mt-4 rounded-2xl border border-primary-100 bg-white px-4 py-3 text-xs font-semibold text-muted">
                <p className="font-extrabold text-ink">How this works</p>
                <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                  <li>We read text from PDFs locally; images are sent to the AI provider for OCR.</li>
                  <li>Extracted classes appear here as editable drafts — uncertain fields are highlighted.</li>
                  <li>Nothing touches your timetable until you press “Save classes”.</li>
                </ol>
              </div>
            </>
          )}
          {extracting && <div className="flex flex-col items-center gap-3 py-14"><Spinner className="h-10 w-10" /><p className="font-display font-bold text-ink">Reading your timetable…</p><p className="text-xs font-semibold text-muted">This usually takes 5–20 seconds.</p></div>}
          {drafts && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-ink"><Sparkles size={15} className="inline text-lavender-500" /> {drafts.length} class{drafts.length === 1 ? '' : 'es'} found — review &amp; correct, then save.</p>
                <button className="text-xs font-extrabold text-muted hover:text-ink" onClick={() => { setDrafts(null); setExtractNote(null); }}>Start over</button>
              </div>
              <div className="mt-3 max-h-[52vh] space-y-2 overflow-y-auto nice-scroll pr-1">
                {drafts.map((d, i) => (
                  <div key={i} className="rounded-2xl border border-primary-100 p-3">
                    <div className="flex items-center gap-2">
                      <UncertainInput value={d.title} uncertain={d.uncertain.includes('title')} onChange={(v) => updateDraft(i, { title: v })} placeholder="Class title" className="flex-1" aria-label="Class title" />
                      <button className="rounded-lg p-1.5 text-muted hover:text-rose-500" onClick={() => setDrafts((ds) => ds?.filter((_, idx) => idx !== i) ?? null)} aria-label="Remove row"><X size={17} /></button>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <select className="input !py-1.5 text-xs" value={d.day_of_week} onChange={(e) => updateDraft(i, { day_of_week: Number(e.target.value) })} aria-label="Day of week">
                        {WEEKDAYS.map((w, idx) => <option key={idx} value={idx}>{w}</option>)}
                      </select>
                      <UncertainInput type="time" value={d.start_time} uncertain={d.uncertain.includes('start_time')} onChange={(v) => updateDraft(i, { start_time: v })} className="text-xs" aria-label="Start time" />
                      <UncertainInput type="time" value={d.end_time} uncertain={d.uncertain.includes('end_time')} onChange={(v) => updateDraft(i, { end_time: v })} className="text-xs" aria-label="End time" />
                      <UncertainInput value={d.location} uncertain={d.uncertain.includes('location')} onChange={(v) => updateDraft(i, { location: v })} placeholder="Room" className="text-xs" aria-label="Location" />
                    </div>
                    {d.uncertain.length > 0 && <p className="mt-1.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-600">Uncertain: {d.uncertain.join(', ')} — please double-check</p>}
                  </div>
                ))}
              </div>
              {draftConflicts && draftConflicts.conflicts.length > 0 && (
                <div role="alert" className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-semibold text-amber-900">
                  <p className="flex items-center gap-1.5 font-extrabold"><AlertTriangle size={15} /> {draftConflicts.conflicts.length} overlap(s) found</p>
                  <ul className="mt-1 list-disc pl-5">{draftConflicts.conflicts.slice(0, 4).map((c, i) => <li key={i}>“{c.title}” overlaps “{c.conflict_with}”</li>)}</ul>
                  <label className="mt-2 flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-amber-600" checked={allowDraftOverlap} onChange={(e) => setAllowDraftOverlap(e.target.checked)} /> Save anyway (overlaps allowed)</label>
                </div>
              )}
              <div className="mt-4 flex justify-end gap-2">
                <button className="btn-ghost" onClick={() => setUploadOpen(false)}>Discard</button>
                <button className="btn-primary" disabled={savingDrafts || drafts.length === 0} onClick={() => void saveDrafts()}>
                  {savingDrafts ? <Loader2 className="animate-spin" size={18} /> : `Save ${drafts.length} class${drafts.length === 1 ? '' : 'es'} to timetable`}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

function UncertainInput({ value, uncertain, onChange, className = '', type = 'text', placeholder, 'aria-label': ariaLabel }: {
  value: string; uncertain?: boolean; onChange: (v: string) => void; className?: string; type?: string; placeholder?: string; 'aria-label'?: string;
}) {
  return (
    <input type={type} placeholder={placeholder} aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)}
      className={`input !py-1.5 ${uncertain ? '!border-amber-400 !bg-amber-50' : ''} ${className}`} />
  );
}

function EntryFormView({ form, setForm, subjects }: { form: EntryForm; setForm: (f: EntryForm) => void; subjects: Subject[] }) {
  return (
    <div className="space-y-4">
      <div><label className="label" htmlFor="class-title">Class title</label><input id="class-title" className="input" placeholder="e.g. Data Structures — Lecture" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><label className="label" htmlFor="class-subject">Subject</label>
          <select id="class-subject" className="input" value={form.subject_id} onChange={(e) => setForm({ ...form, subject_id: e.target.value })}>
            <option value="">— No subject —</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div><label className="label" htmlFor="class-day">Day</label><select id="class-day" className="input" value={form.day_of_week} onChange={(e) => setForm({ ...form, day_of_week: Number(e.target.value) })}>{WEEKDAYS.map((w, i) => <option key={i} value={i}>{w}</option>)}</select></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label" htmlFor="class-start">Start</label><input id="class-start" type="time" className="input" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></div>
          <div><label className="label" htmlFor="class-end">End</label><input id="class-end" type="time" className="input" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></div>
        </div>
        <div><label className="label" htmlFor="class-room">Location</label><input id="class-room" className="input" placeholder="Room 204" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></div>
        <div><label className="label" htmlFor="class-teacher">Teacher <span className="text-muted">(optional)</span></label><input id="class-teacher" className="input" placeholder="Dr. Rao" value={form.teacher} onChange={(e) => setForm({ ...form, teacher: e.target.value })} /></div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="label !mb-0">Repeats</span>
        {(['weekly', 'once'] as const).map((r) => (
          <button key={r} type="button" onClick={() => setForm({ ...form, recurrence: r })} aria-pressed={form.recurrence === r}
            className={`rounded-full border-2 px-4 py-1.5 text-xs font-extrabold transition ${form.recurrence === r ? 'border-primary-400 bg-primary-50 text-primary-700' : 'border-primary-100 text-muted hover:border-primary-200'}`}>
            {r === 'weekly' ? 'Every week' : 'One-time only'}
          </button>
        ))}
        {form.recurrence === 'once' && <input type="date" className="input w-40" value={form.once_date} onChange={(e) => setForm({ ...form, once_date: e.target.value })} aria-label="Date of one-time class" />}
      </div>
      {form.start_time >= form.end_time && <p className="text-xs font-bold text-rose-600">Start time must be before end time.</p>}
    </div>
  );
}
