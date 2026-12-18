import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastNotice {
  id: string;
  title: string;
  detail?: string;
  tone?: ToastTone;
}

const TONE_STYLES: Record<ToastTone, { border: string; icon: React.ReactNode }> = {
  success: {
    border: 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]',
    icon: <CheckCircle2 className="w-4 h-4 text-[#16a34a] shrink-0 mt-0.5" />,
  },
  info: {
    border: 'border-[#bfdbfe] bg-[#eff6ff] text-[#1e3a8a]',
    icon: <Info className="w-4 h-4 text-[#2b8bf2] shrink-0 mt-0.5" />,
  },
  warning: {
    border: 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]',
    icon: <AlertTriangle className="w-4 h-4 text-[#d97706] shrink-0 mt-0.5" />,
  },
  error: {
    border: 'border-[#fecaca] bg-[#fff5f5] text-[#991b1b]',
    icon: <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0 mt-0.5" />,
  },
};

export function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: readonly ToastNotice[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[var(--z-toast)] flex flex-col gap-2 max-w-[360px] w-[calc(100vw-2rem)]"
    >
      {toasts.map((t) => {
        const style = TONE_STYLES[t.tone ?? 'info'];
        return (
          <div
            key={t.id}
            role="status"
            className={`rounded-[10px] border p-3.5 shadow-[var(--shadow-popover)] flex items-start justify-between gap-2.5 ${style.border}`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {style.icon}
              <div className="min-w-0">
                <div className="text-[13px] font-medium leading-snug">{t.title}</div>
                {t.detail && (
                  <div className="text-[12px] opacity-85 mt-0.5 leading-snug">{t.detail}</div>
                )}
              </div>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(t.id)}
              className="p-1 rounded hover:bg-black/5 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
