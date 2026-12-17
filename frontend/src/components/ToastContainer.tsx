import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import React from 'react';
import { ToastNotification } from '../types/relief';

interface ToastContainerProps {
  toasts: ToastNotification[];
  onDismiss: (id: string) => void;
}

const TONE_CLASS: Record<ToastNotification['tone'], string> = {
  success: 'border-emerald-500/50 bg-emerald-950/90 text-emerald-100',
  warning: 'border-amber-500/50 bg-amber-950/90 text-amber-100',
  error: 'border-rose-500/50 bg-rose-950/90 text-rose-100',
  info: 'border-cyan-500/50 bg-cyan-950/90 text-cyan-100',
};

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex items-start gap-2.5 rounded-xl border p-3 shadow-2xl backdrop-blur-md ${TONE_CLASS[toast.tone]}`}
        >
          {toast.tone === 'success' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />}
          {toast.tone === 'warning' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />}
          {toast.tone === 'error' && <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />}
          {toast.tone === 'info' && <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold">{toast.title}</div>
            <div className="mt-0.5 text-[11px] opacity-90">{toast.detail}</div>
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="rounded p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
