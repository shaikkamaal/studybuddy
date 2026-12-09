import {
  createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode,
} from 'react';
import { CheckCircle2, Info, X, XCircle, AlertTriangle } from 'lucide-react';

/* ---------------------------------- Toast ---------------------------------- */
type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface ToastItem { id: number; kind: ToastKind; message: string; }
interface ToastCtx { toast: (kind: ToastKind, message: string) => void; }
const ToastContext = createContext<ToastCtx | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const toast = useCallback((kind: ToastKind, message: string) => {
    const id = ++idRef.current;
    setItems((list) => [...list.slice(-2), { id, kind, message }]);
    window.setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 4500);
  }, []);
  const icon = (k: ToastKind) => k === 'success' ? <CheckCircle2 size={18} className="text-mint-500" />
    : k === 'error' ? <XCircle size={18} className="text-rose-500" />
    : k === 'warning' ? <AlertTriangle size={18} className="text-amber-500" />
    : <Info size={18} className="text-primary-500" />;
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-20 sm:bottom-6 left-1/2 z-[100] flex w-full max-w-md -translate-x-1/2 flex-col gap-2 px-4" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="flex items-start gap-2.5 rounded-2xl border border-primary-100 bg-white/95 px-4 py-3 text-sm font-semibold text-ink shadow-pop backdrop-blur animate-slideUp">
            <span className="mt-0.5 shrink-0">{icon(t.kind)}</span>
            <span className="min-w-0">{t.message}</span>
            <button onClick={() => setItems((l) => l.filter((x) => x.id !== t.id))} className="ml-auto shrink-0 rounded-lg p-0.5 text-muted hover:text-ink" aria-label="Dismiss">
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx.toast;
}

/* ---------------------------------- Modal --------------------------------- */
export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 bg-ink/45 backdrop-blur-[2px] cursor-default" onClick={onClose} aria-label="Close dialog" />
      <div className={`relative max-h-[94dvh] w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 shadow-pop animate-slideUp nice-scroll`}>
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
          <button onClick={onClose} className="icon-btn" aria-label="Close"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', danger, onConfirm, onClose }: {
  title: string; message: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-[15px] leading-relaxed text-ink/85">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}

/* ------------------------------- Loading etc ------------------------------- */
export function Spinner({ className = 'h-6 w-6' }: { className?: string }) {
  return <div className={`animate-spin rounded-full border-[3px] border-primary-200 border-t-primary-500 ${className}`} role="status" aria-label="Loading" />;
}
export function FullPageSpinner() {
  return <div className="flex min-h-screen items-center justify-center bg-mist"><Spinner className="h-10 w-10" /></div>;
}
export function EmptyState({ icon, title, subtitle, action }: { icon: ReactNode; title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-primary-100 bg-primary-50/30 px-6 py-10 text-center">
      <div className="text-primary-300">{icon}</div>
      <p className="font-display font-bold text-ink">{title}</p>
      {subtitle && <p className="max-w-sm text-sm text-muted">{subtitle}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-rose-100 bg-rose-50 px-6 py-10 text-center">
      <XCircle className="text-rose-400" size={32} />
      <p className="max-w-md text-sm font-semibold text-rose-700">{message}</p>
      {onRetry && <button className="btn-outline !border-rose-200 !text-rose-600 hover:!bg-rose-50" onClick={onRetry}>Try again</button>}
    </div>
  );
}
