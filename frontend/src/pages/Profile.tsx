import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  User, Building2, Clock3, Bell, ShieldCheck, Trash2, Loader2, Camera, Check, LogOut, AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Modal, Spinner, useToast } from '../components/ui';
import api, { ApiError } from '../lib/api';

const TABS = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'academics', label: 'Academics', icon: Building2 },
  { id: 'preferences', label: 'Study preferences', icon: Clock3 },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'security', label: 'Security', icon: ShieldCheck },
] as const;
type Tab = (typeof TABS)[number]['id'];

const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year', 'Postgraduate'];
const SEMESTERS = ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8'];
const TIMES = [
  { id: 'morning', label: 'Morning', hint: '6–10 AM' }, { id: 'afternoon', label: 'Afternoon', hint: '1–5 PM' },
  { id: 'evening', label: 'Evening', hint: '5:30–10 PM' }, { id: 'night', label: 'Night owl', hint: '8–11 PM' },
] as const;

export default function Profile() {
  const { user, profile, loading, refresh, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('profile');
  const [name, setName] = useState('');
  const [academics, setAcademics] = useState({ college: '', degree: '', year: YEARS[0], semester: SEMESTERS[0] });
  const [prefs, setPrefs] = useState({ daily_hours: 2, preferred_time: 'evening', focus_minutes: 25, short_break_minutes: 5, long_break_minutes: 15 });
  const [busy, setBusy] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteAck, setDeleteAck] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setName(user?.name ?? '');
    setAcademics({ college: profile.college, degree: profile.degree, year: profile.year || YEARS[0], semester: profile.semester || SEMESTERS[0] });
    setPrefs({ daily_hours: profile.daily_hours, preferred_time: profile.preferred_time, focus_minutes: profile.focus_minutes, short_break_minutes: profile.short_break_minutes, long_break_minutes: profile.long_break_minutes });
  }, [profile, user?.name]);

  if (loading || !profile || !user) return <div className="flex justify-center py-24"><Spinner className="h-10 w-10" /></div>;

  const saveProfile = async () => {
    setBusy('profile');
    try { await api('/profile', { method: 'PUT', body: { name } }); await refresh(); toast('success', 'Profile updated.'); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not save.'); }
    finally { setBusy(null); }
  };
  const saveAcademics = async () => {
    setBusy('academics');
    try { await api('/profile', { method: 'PUT', body: academics }); await refresh(); toast('success', 'Academic details saved.'); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not save.'); }
    finally { setBusy(null); }
  };
  const savePrefs = async () => {
    setBusy('prefs');
    try {
      await api('/profile', { method: 'PUT', body: { daily_hours: prefs.daily_hours, preferred_time: prefs.preferred_time } });
      await api('/settings', { method: 'PUT', body: { focus_minutes: prefs.focus_minutes, short_break_minutes: prefs.short_break_minutes, long_break_minutes: prefs.long_break_minutes } });
      await refresh();
      toast('success', 'Study preferences saved. Future plans will respect them.');
    } catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not save.'); }
    finally { setBusy(null); }
  };
  const toggleNotify = async (key: 'notify_exam' | 'notify_task' | 'notify_plan' | 'notify_achievement') => {
    const next = profile[key] ? 0 : 1;
    try { await api('/settings', { method: 'PUT', body: { [key]: Boolean(next) } }); await refresh(); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not update.'); }
  };
  const changePassword = async () => {
    if (pw.newPassword !== pw.confirm) return toast('error', 'New passwords do not match.');
    setBusy('pw');
    try {
      await api('/auth/change-password', { method: 'POST', body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } });
      setPw({ currentPassword: '', newPassword: '', confirm: '' });
      toast('success', 'Password changed. Other sessions will need to log in again.');
    } catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not change password.'); }
    finally { setBusy(null); }
  };
  const uploadAvatar = async (file: File) => {
    setAvatarBusy(true);
    const fd = new FormData();
    fd.append('file', file);
    try { await api('/profile/avatar', { method: 'POST', formData: fd }); await refresh(); toast('success', 'Looking sharp! Avatar updated.'); }
    catch (err) { toast('error', err instanceof ApiError ? err.message : 'Could not upload avatar.'); }
    finally { setAvatarBusy(false); }
  };
  const deleteAccount = async () => {
    setDeleting(true);
    try {
      await api('/auth/account', { method: 'DELETE', body: { password: deletePassword } });
      toast('success', 'Your account and all data have been deleted. Take care! 👋');
      await logout();
      navigate('/register', { replace: true });
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not delete account.');
    } finally {
      setDeleting(false);
    }
  };

  const avatarUrl = profile.avatar_file_id ? `/api/uploads/${profile.avatar_file_id}` : null;
  const initials = user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="font-display text-2xl font-extrabold text-ink">Profile & Settings</h1>

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 nice-scroll" role="tablist" aria-label="Profile sections">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`flex shrink-0 items-center gap-2 rounded-2xl border px-4 py-2 text-[13px] font-extrabold transition ${tab === t.id ? 'border-primary-400 bg-primary-500 text-white shadow-card' : 'border-primary-100 bg-white text-muted hover:text-ink'}`}>
            <t.icon size={16} /> {t.label}
          </button>
        ))}
      </div>

      {/* PROFILE */}
      {tab === 'profile' && (
        <section className="card p-6">
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
            <div className="relative">
              {avatarUrl
                ? <img src={avatarUrl} alt="Your avatar" className="h-28 w-28 rounded-3xl object-cover ring-4 ring-primary-100" />
                : <div className="flex h-28 w-28 items-center justify-center rounded-3xl bg-lavender-200 font-display text-3xl font-extrabold text-lavender-700 ring-4 ring-primary-100">{initials}</div>}
              <button onClick={() => fileRef.current?.click()} disabled={avatarBusy} className="absolute -bottom-2 -right-2 flex h-10 w-10 items-center justify-center rounded-2xl bg-primary-500 text-white shadow-pop transition hover:bg-primary-600" aria-label="Change avatar">
                {avatarBusy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
              </button>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f); e.target.value = ''; }} />
            </div>
            <div className="w-full flex-1 space-y-4">
              <div><label className="label" htmlFor="p-name">Full name</label><input id="p-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
              <div><label className="label" htmlFor="p-email">Email <span className="text-muted">(can't be changed)</span></label><input id="p-email" className="input !bg-primary-50/60 text-muted" value={user.email} disabled /></div>
              <div className="flex justify-end"><button className="btn-primary" disabled={busy === 'profile' || name.trim().length < 2} onClick={() => void saveProfile()}>{busy === 'profile' ? <Loader2 className="animate-spin" size={18} /> : <><Check size={17} /> Save profile</>}</button></div>
            </div>
          </div>
        </section>
      )}

      {/* ACADEMICS */}
      {tab === 'academics' && (
        <section className="card p-6">
          <h2 className="font-display font-extrabold text-ink">Academic details</h2>
          <p className="text-xs font-semibold text-muted">Buddy uses this to pitch study plans at the right level.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className="label" htmlFor="a-college">College / University</label><input id="a-college" className="input" value={academics.college} onChange={(e) => setAcademics({ ...academics, college: e.target.value })} placeholder="e.g. Anna University" /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="a-degree">Degree / Program</label><input id="a-degree" className="input" value={academics.degree} onChange={(e) => setAcademics({ ...academics, degree: e.target.value })} placeholder="e.g. B.Tech CSE" /></div>
            <div><label className="label" htmlFor="a-year">Academic year</label><select id="a-year" className="input" value={academics.year} onChange={(e) => setAcademics({ ...academics, year: e.target.value })}>{YEARS.map((y) => <option key={y}>{y}</option>)}</select></div>
            <div><label className="label" htmlFor="a-sem">Semester</label><select id="a-sem" className="input" value={academics.semester} onChange={(e) => setAcademics({ ...academics, semester: e.target.value })}>{SEMESTERS.map((s) => <option key={s}>{s}</option>)}</select></div>
          </div>
          <div className="mt-5 flex justify-end"><button className="btn-primary" disabled={busy === 'academics'} onClick={() => void saveAcademics()}>{busy === 'academics' ? <Loader2 className="animate-spin" size={18} /> : <><Check size={17} /> Save academics</>}</button></div>
        </section>
      )}

      {/* PREFERENCES */}
      {tab === 'preferences' && (
        <section className="card p-6">
          <h2 className="font-display font-extrabold text-ink">Study preferences</h2>
          <p className="text-xs font-semibold text-muted">These shape how the AI Planner books your focus sessions.</p>
          <div className="mt-4">
            <span className="label">Daily study time — <b className="text-primary-700">{prefs.daily_hours}h</b></span>
            <input type="range" min={0.5} max={10} step={0.5} value={prefs.daily_hours} onChange={(e) => setPrefs({ ...prefs, daily_hours: Number(e.target.value) })} className="w-full accent-primary-500" aria-label="Daily study hours" />
            <div className="flex justify-between text-[10px] font-bold text-muted"><span>0.5h</span><span>10h</span></div>
          </div>
          <div className="mt-5">
            <span className="label">Preferred study time</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {TIMES.map((t) => (
                <button key={t.id} onClick={() => setPrefs({ ...prefs, preferred_time: t.id })} aria-pressed={prefs.preferred_time === t.id}
                  className={`flex flex-col items-center rounded-2xl border-2 px-3 py-3 transition ${prefs.preferred_time === t.id ? 'border-primary-400 bg-primary-50 shadow-card' : 'border-primary-100 hover:border-primary-200'}`}>
                  <span className="text-[13px] font-extrabold text-ink">{t.label}</span>
                  <span className="text-[10px] font-semibold text-muted">{t.hint}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-5">
            <span className="label">Focus timer lengths</span>
            <div className="grid grid-cols-3 gap-3">
              {([['focus_minutes', 'Focus'], ['short_break_minutes', 'Short break'], ['long_break_minutes', 'Long break']] as const).map(([key, label]) => (
                <div key={key} className="rounded-2xl border border-primary-100 p-3 text-center">
                  <p className="text-[10px] font-extrabold uppercase tracking-widest text-muted">{label}</p>
                  <div className="mt-1.5 flex items-center justify-center gap-1.5">
                    <button className="h-7 w-7 rounded-lg bg-primary-50 font-extrabold text-primary-700 hover:bg-primary-100" onClick={() => setPrefs({ ...prefs, [key]: Math.max(key === 'focus_minutes' ? 5 : 1, prefs[key] - 5) })} aria-label="Decrease">−</button>
                    <input type="number" min={1} max={180} className="w-12 rounded-lg border border-primary-100 py-1 text-center font-display font-extrabold focus:outline-none focus:ring-2 focus:ring-primary-200" value={prefs[key]} onChange={(e) => setPrefs({ ...prefs, [key]: Number(e.target.value) })} aria-label={`${label} minutes`} />
                    <button className="h-7 w-7 rounded-lg bg-primary-50 font-extrabold text-primary-700 hover:bg-primary-100" onClick={() => setPrefs({ ...prefs, [key]: Math.min(key === 'focus_minutes' ? 180 : 90, prefs[key] + 5) })} aria-label="Increase">+</button>
                  </div>
                  <p className="mt-1 text-[10px] font-bold text-muted">minutes</p>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-5 flex justify-end"><button className="btn-primary" disabled={busy === 'prefs'} onClick={() => void savePrefs()}>{busy === 'prefs' ? <Loader2 className="animate-spin" size={18} /> : <><Check size={17} /> Save preferences</>}</button></div>
        </section>
      )}

      {/* NOTIFICATIONS */}
      {tab === 'notifications' && (
        <section className="card p-6">
          <h2 className="font-display font-extrabold text-ink">Notification settings</h2>
          <p className="text-xs font-semibold text-muted">In-app only — pick what deserves your attention. Coach, never nag.</p>
          <ul className="mt-4 divide-y divide-primary-50">
            {([
              ['notify_exam', 'Exam reminders', 'Alerts 3 days before exams that aren’t marked ready'],
              ['notify_task', 'Task deadlines', 'Nudges for overdue and due-tomorrow tasks'],
              ['notify_plan', 'Study plan updates', 'When your AI plan is generated or regenerated'],
              ['notify_achievement', 'Achievements', 'Celebration when you unlock a badge'],
            ] as const).map(([key, title, hint]) => (
              <li key={key} className="flex items-center justify-between gap-4 py-4">
                <div><p className="text-sm font-extrabold text-ink">{title}</p><p className="text-[11px] font-semibold text-muted">{hint}</p></div>
                <button role="switch" aria-checked={Boolean(profile[key])} aria-label={title} onClick={() => void toggleNotify(key)}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition ${profile[key] ? 'bg-mint-500' : 'bg-primary-100'}`}>
                  <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${profile[key] ? 'left-6' : 'left-1'}`} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* SECURITY */}
      {tab === 'security' && (
        <div className="space-y-4">
          <section className="card p-6">
            <h2 className="font-display font-extrabold text-ink">Change password</h2>
            <div className="mt-4 grid max-w-md gap-4">
              <div><label className="label" htmlFor="pw-cur">Current password</label><input id="pw-cur" type="password" autoComplete="current-password" className="input" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></div>
              <div><label className="label" htmlFor="pw-new">New password</label><input id="pw-new" type="password" autoComplete="new-password" className="input" placeholder="At least 8 characters with a number" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></div>
              <div><label className="label" htmlFor="pw-conf">Confirm new password</label><input id="pw-conf" type="password" autoComplete="new-password" className="input" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></div>
              <div><button className="btn-primary" disabled={busy === 'pw' || !pw.currentPassword || pw.newPassword.length < 8} onClick={() => void changePassword()}>{busy === 'pw' ? <Loader2 className="animate-spin" size={18} /> : 'Update password'}</button></div>
            </div>
          </section>

          <section className="card p-6">
            <h2 className="font-display font-extrabold text-ink">Session</h2>
            <p className="mt-1 text-xs font-semibold text-muted">Log out of StudyBuddy on this device.</p>
            <button className="btn-outline mt-3" onClick={() => void logout().then(() => navigate('/login', { replace: true }))}><LogOut size={17} /> Log out</button>
          </section>

          <section className="card border-rose-200 p-6">
            <h2 className="flex items-center gap-2 font-display font-extrabold text-rose-600"><AlertTriangle size={19} /> Danger zone</h2>
            <p className="mt-1 text-xs font-semibold text-muted">Deleting your account permanently removes your subjects, exams, timetable, tasks, plans, focus history, chats and files. This cannot be undone.</p>
            <button className="btn-danger mt-3 !bg-rose-600 text-sm" onClick={() => setDeleteOpen(true)}><Trash2 size={16} /> Delete my account</button>
          </section>
        </div>
      )}

      {/* Delete account modal */}
      {deleteOpen && (
        <Modal title="Delete account forever?" onClose={() => setDeleteOpen(false)}>
          <p className="text-sm font-semibold leading-relaxed text-ink/90">This wipes <b>everything</b> tied to your account. Type your password to confirm.</p>
          <div className="mt-4">
            <label className="label" htmlFor="del-pw">Your password</label>
            <input id="del-pw" type="password" autoComplete="current-password" className="input" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} />
            <label className="mt-3 flex cursor-pointer items-start gap-2 text-[13px] font-semibold text-muted">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-rose-600" checked={deleteAck} onChange={(e) => setDeleteAck(e.target.checked)} />
              I understand this permanently deletes all of my StudyBuddy data.
            </label>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn-ghost" onClick={() => setDeleteOpen(false)}>Keep my account</button>
            <button className="btn-danger" disabled={!deleteAck || !deletePassword || deleting} onClick={() => void deleteAccount()}>{deleting ? <Loader2 className="animate-spin" size={18} /> : 'Delete everything'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
