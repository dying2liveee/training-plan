import { AlertCircle, CheckCircle2, Undo2 } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'info' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss?: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  const toneClass =
    toast.tone === 'error'
      ? 'border-rose-500/40 bg-surface text-rose-400'
      : toast.tone === 'success'
        ? 'border-emerald-500/40 bg-surface text-emerald-400'
        : 'border-border-subtle bg-surface text-text-primary';

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-nav-offset z-[60] flex justify-center px-4 md:inset-x-auto md:bottom-6 md:right-6 md:justify-end md:px-0"
    >
      <div
        className={`pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-medium shadow-xl ${toneClass}`}
      >
        {toast.tone === 'error' ? (
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
        ) : (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
        )}
        <span className="text-text-primary">{toast.text}</span>

        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            onClick={() => {
              toast.onAction?.();
              onDismiss?.();
            }}
            className="ml-1 inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 text-xs font-semibold text-sky-400 hover:bg-sky-500/30 active:scale-95"
          >
            <Undo2 className="h-3.5 w-3.5" />
            {toast.actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}
