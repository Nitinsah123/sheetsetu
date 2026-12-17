import React from 'react';
import { RequestStatus, UrgencyLevel } from '../types/relief';

const STATUS_STYLES: Record<RequestStatus, string> = {
  QUEUED_OFFLINE: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  SYNCING: 'bg-sky-500/15 text-sky-300 border-sky-500/40 animate-pulse',
  QUEUED_SQS: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
  OPEN: 'bg-blue-500/15 text-blue-300 border-blue-500/40',
  CLAIMED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  DUPLICATE_IGNORED: 'bg-violet-500/15 text-violet-300 border-violet-500/40',
  ESCALATED: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
  DLQ_FAILED: 'bg-red-600/20 text-red-300 border-red-500/50',
};

const URGENCY_STYLES: Record<UrgencyLevel, string> = {
  Critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  High: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  Medium: 'bg-slate-600/30 text-slate-300 border-slate-500/40',
};

export const StatusBadge: React.FC<{ status: RequestStatus }> = ({ status }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-tight ${STATUS_STYLES[status]}`}
  >
    <span className="h-1.5 w-1.5 rounded-full bg-current" />
    {status}
  </span>
);

export const UrgencyBadge: React.FC<{ urgency: UrgencyLevel }> = ({ urgency }) => (
  <span
    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${URGENCY_STYLES[urgency]}`}
  >
    {urgency}
  </span>
);
