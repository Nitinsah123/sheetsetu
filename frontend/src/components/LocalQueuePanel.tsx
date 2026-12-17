import { Database, RefreshCw, Trash2 } from 'lucide-react';
import React from 'react';
import { StorageBackendKind } from '../lib/storage';
import { QueuedOfflineItem } from '../types/relief';
import { StatusBadge } from './StatusBadge';

interface LocalQueuePanelProps {
  items: QueuedOfflineItem[];
  storageBackend: StorageBackendKind;
  isEffectiveOnline: boolean;
  isSyncing: boolean;
  onSyncNow: () => void;
  onClearQueue: () => void;
}

export const LocalQueuePanel: React.FC<LocalQueuePanelProps> = ({
  items,
  storageBackend,
  isEffectiveOnline,
  isSyncing,
  onSyncNow,
  onClearQueue,
}) => {
  const pendingCount = items.filter(
    (item) => item.status === 'QUEUED_OFFLINE' || item.status === 'SYNCING'
  ).length;

  return (
    <div className="rounded-2xl border border-slate-800 bg-surface-900/95 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <Database className="h-4 w-4 text-amber-400" />
            Durable Local Queue
            <span className="rounded-md border border-slate-700 bg-surface-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
              {storageBackend}
            </span>
          </h3>
          <p className="text-[11px] text-slate-400">
            Auto-syncs with exponential backoff when network recovers
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {pendingCount > 0 && isEffectiveOnline && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={isSyncing}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
              Sync Now
            </button>
          )}
          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearQueue}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-surface-950 px-2 py-1 text-[11px] text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300"
              title="Clear local queue history"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-slate-800 bg-surface-950/50 p-4 text-center text-xs text-slate-500">
          No local requests buffered yet. Toggle <span className="text-amber-300">Network: OFFLINE</span>{' '}
          and submit an SOS request to test durable IndexedDB queueing.
        </div>
      ) : (
        <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
          {items.map((item) => (
            <div
              key={item.idempotencyKey}
              className="rounded-xl border border-slate-800/90 bg-surface-950/80 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-100">
                    {item.payload.district}, {item.payload.state}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                    SHA-256: {item.idempotencyKey.slice(0, 18)}… • Score {item.priorityScore}
                  </div>
                </div>
                <StatusBadge status={item.status} />
              </div>

              {(item.retryCount > 0 || item.lastError) && (
                <div className="mt-1.5 flex items-center justify-between rounded-md bg-slate-900/90 px-2 py-1 font-mono text-[10px] text-amber-300">
                  <span>Retries: {item.retryCount}</span>
                  {item.lastError && <span className="truncate pl-2">{item.lastError}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
