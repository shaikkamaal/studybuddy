import { useCallback, useEffect, useState } from 'react';
import {
  Bell, BellOff, GraduationCap, ListTodo, Sparkles, Trophy, Info, Trash2, CheckCheck, Inbox,
} from 'lucide-react';
import { Spinner, ErrorState, EmptyState, useToast } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { Notification } from '../lib/types';

const TYPE_ICONS: Record<string, typeof Bell> = {
  exam: GraduationCap, task: ListTodo, plan: Sparkles, achievement: Trophy, info: Info,
};
const TYPE_TINTS: Record<string, string> = {
  exam: 'bg-rose-100 text-rose-600', task: 'bg-amber-100 text-amber-700',
  plan: 'bg-primary-100 text-primary-600', achievement: 'bg-amber-100 text-amber-600', info: 'bg-primary-100 text-primary-600',
};

const timeAgo = (iso: string) => {
  const t = new Date(iso.replace(' ', 'T') + (iso.includes('Z') ? '' : 'Z')).getTime();
  const diff = Math.max(0, Date.now() - t) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
};

export default function Notifications() {
  const toast = useToast();
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setItems(await api<Notification[]>('/notifications')); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Could not load notifications.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const markRead = async (n: Notification) => {
    if (n.read) return;
    setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read: 1 } : x)));
    await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
  };
  const markAll = async () => {
    setItems((xs) => xs.map((x) => ({ ...x, read: 1 })));
    await api('/notifications/read-all', { method: 'POST' }).catch(() => undefined);
    toast('success', 'All caught up.');
  };
  const remove = async (id: string) => {
    setItems((xs) => xs.filter((x) => x.id !== id));
    await api(`/notifications/${id}`, { method: 'DELETE' }).catch(() => undefined);
  };

  if (loading) return <div className="flex justify-center py-24"><Spinner className="h-10 w-10" /></div>;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  const unread = items.filter((n) => !n.read).length;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-extrabold text-ink">
            <Bell className="text-lavender-500" size={26} /> Notifications
            {unread > 0 && <span className="chip bg-lavender-100 text-lavender-700">{unread} unread</span>}
          </h1>
          <p className="mt-0.5 text-xs font-semibold text-muted">Gentle, specific reminders — never guilt trips. Exam, task and plan alerts appear here automatically.</p>
        </div>
        {unread > 0 && <button className="btn-ghost text-sm" onClick={() => void markAll()}><CheckCheck size={16} /> Mark all read</button>}
      </div>

      {items.length === 0 ? (
        <EmptyState icon={<Inbox size={44} />} title="All quiet for now" subtitle="When exams approach, deadlines loom or Buddy unlocks an achievement for you, it will show up here." />
      ) : (
        <ul className="space-y-2">
          {items.map((n) => {
            const Icon = TYPE_ICONS[n.type] ?? Bell;
            const tint = TYPE_TINTS[n.type] ?? TYPE_TINTS.info;
            return (
              <li key={n.id}>
                <div role="button" tabIndex={0} onClick={() => void markRead(n)} onKeyDown={(e) => e.key === 'Enter' && void markRead(n)}
                  className={`card flex cursor-pointer items-start gap-3 px-4 py-3.5 transition hover:shadow-pop ${n.read ? 'opacity-70' : 'ring-1 ring-lavender-200'}`}>
                  <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${tint}`}><Icon size={19} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {!n.read && <span className="h-2 w-2 shrink-0 rounded-full bg-lavender-500" aria-label="Unread" />}
                      <p className="min-w-0 text-sm font-extrabold leading-snug text-ink">{n.title}</p>
                    </div>
                    {n.body && <p className="mt-0.5 text-[12px] font-semibold leading-snug text-muted">{n.body}</p>}
                    <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-muted/70">{timeAgo(n.created_at)}</p>
                  </div>
                  <button className="icon-btn shrink-0 hover:!bg-rose-50 hover:!text-rose-500" onClick={(e) => { e.stopPropagation(); void remove(n.id); }} aria-label="Delete notification"><Trash2 size={18} /></button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="flex items-start gap-2 rounded-2xl border border-primary-100 bg-primary-50/50 px-4 py-3 text-[11px] font-semibold leading-relaxed text-muted">
        <BellOff size={14} className="mt-0.5 shrink-0" /> This build ships in-app notifications only. Browser push notifications require a push service (VAPID keys + a service worker) — see docs/DEPLOYMENT.md for how to enable them. We don't fake push that isn't wired up.
      </p>
    </div>
  );
}
