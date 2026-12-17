import { Activity, Terminal } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { AuditEventSource, AuditLogEntry } from '../types/relief';

interface TelemetryPanelProps {
  logs: AuditLogEntry[];
}

type TelemetryFilter = 'ALL' | 'DYNAMODB' | 'SQS_DLQ' | 'STEP_FN' | 'PWA';

const SOURCE_STYLE: Record<AuditEventSource, string> = {
  PWA: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  API_GW: 'border-slate-600 bg-slate-800 text-slate-300',
  LAMBDA: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  DYNAMODB: 'border-blue-500/40 bg-blue-500/15 text-blue-300',
  SQS: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  DLQ: 'border-red-500/40 bg-red-500/15 text-red-300',
  STEP_FUNCTIONS: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
  SNS: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  LOCAL_MIRROR: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

function statusBadgeStyle(status?: number): string {
  if (!status) return 'bg-slate-800 text-slate-300';
  if (status === 409) return 'bg-rose-500/20 text-rose-300 border border-rose-500/40';
  if (status >= 400) return 'bg-red-500/20 text-red-300 border border-red-500/40';
  if (status === 202) return 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40';
  return 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
}

export const TelemetryPanel: React.FC<TelemetryPanelProps> = ({ logs }) => {
  const [filter, setFilter] = useState<TelemetryFilter>('ALL');

  const filteredLogs = useMemo(() => {
    if (filter === 'ALL') return logs;
    if (filter === 'DYNAMODB') return logs.filter((l) => l.source === 'DYNAMODB');
    if (filter === 'SQS_DLQ') return logs.filter((l) => l.source === 'SQS' || l.source === 'DLQ');
    if (filter === 'STEP_FN') {
      return logs.filter((l) => l.source === 'STEP_FUNCTIONS' || l.source === 'SNS');
    }
    return logs.filter((l) => l.source === 'PWA');
  }, [logs, filter]);

  return (
    <div className="rounded-2xl border border-slate-800 bg-surface-900/95 p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <Terminal className="h-4 w-4 text-emerald-400" />
            Live System Telemetry &amp; Audit Log
          </h3>
          <p className="text-[11px] text-slate-400">
            Real-time DynamoDB conditional checks, SQS/DLQ events, Step Functions &amp; PWA sync
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'DYNAMODB', label: 'DynamoDB' },
              { id: 'SQS_DLQ', label: 'SQS/DLQ' },
              { id: 'STEP_FN', label: 'StepFn/SNS' },
              { id: 'PWA', label: 'PWA' },
            ] as { id: TelemetryFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                filter === tab.id
                  ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-800 bg-surface-950 text-slate-400 hover:border-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 max-h-72 space-y-1.5 overflow-y-auto pr-1 font-mono text-[11px]">
        {filteredLogs.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
            <Activity className="h-4 w-4" />
            Awaiting telemetry events...
          </div>
        ) : (
          filteredLogs.map((entry) => (
            <div
              key={entry.eventId}
              className="flex flex-wrap items-start gap-2 rounded-lg border border-slate-800/80 bg-surface-950/85 px-2.5 py-2"
            >
              <span className="shrink-0 text-[10px] text-slate-500">
                {new Date(entry.timestamp).toLocaleTimeString()}
              </span>
              <span
                className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${SOURCE_STYLE[entry.source]}`}
              >
                {entry.source}
              </span>
              {entry.httpStatus && (
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${statusBadgeStyle(entry.httpStatus)}`}
                >
                  {entry.httpStatus}
                </span>
              )}
              <span className="shrink-0 font-semibold text-slate-300">{entry.action}</span>
              <span className="min-w-0 flex-1 text-slate-300">{entry.message}</span>
              {entry.idempotencyKey && (
                <span className="shrink-0 text-[10px] text-slate-500">
                  [{entry.idempotencyKey.slice(0, 8)}]
                </span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
