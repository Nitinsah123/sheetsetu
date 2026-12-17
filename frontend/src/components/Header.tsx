import {
  CloudOff,
  MountainSnow,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import React from 'react';

interface HeaderProps {
  isEffectiveOnline: boolean;
  isSimulatedOnline: boolean;
  browserOnline: boolean;
  onToggleSimulatedOnline: () => void;
  isSyncing: boolean;
  offlinePendingCount: number;
  backoffSeconds: number | null;
  backendHealthy: boolean;
  backendService: string;
  onOpenDemoDrawer: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  isEffectiveOnline,
  isSimulatedOnline,
  browserOnline,
  onToggleSimulatedOnline,
  isSyncing,
  offlinePendingCount,
  backoffSeconds,
  backendHealthy,
  backendService,
  onOpenDemoDrawer,
}) => {
  const renderSyncPill = () => {
    if (!isEffectiveOnline) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-200">
          <CloudOff className="h-3.5 w-3.5" />
          OFFLINE BUFFER ({offlinePendingCount} QUEUED)
        </span>
      );
    }

    if (isSyncing) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-3 py-1 text-xs font-medium text-sky-200">
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          SYNCING{backoffSeconds ? ` (BACKOFF ${backoffSeconds}s)` : '...'}
        </span>
      );
    }

    if (offlinePendingCount > 0) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-3 py-1 text-xs font-medium text-cyan-200">
          <RefreshCw className="h-3.5 w-3.5" />
          PENDING SYNC ({offlinePendingCount})
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-200">
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        MESH SYNCED
      </span>
    );
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-surface-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/20 to-blue-600/20 text-cyan-300 shadow-lg shadow-cyan-950/40">
            <MountainSnow className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-white">SheetSetu</h1>
              <span className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
                AWS Winter Hacks
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Fault-Tolerant, Offline-First Relief &amp; Supply Coordination Mesh • Pan-India
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Backend health indicator */}
          <span
            className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] xl:inline-flex ${
              backendHealthy
                ? 'border-slate-700 bg-slate-900/80 text-slate-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
            }`}
            title={`Backend status: ${backendService}`}
          >
            <Server className="h-3 w-3 text-cyan-400" />
            {backendHealthy ? backendService : 'BACKEND UNREACHABLE'}
          </span>

          {/* Sync Status Pill */}
          {renderSyncPill()}

          {/* Network Online / Offline Simulator Toggle */}
          <button
            type="button"
            onClick={onToggleSimulatedOnline}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
              isEffectiveOnline
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-rose-500/50 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
            }`}
            title={
              browserOnline
                ? 'Click to simulate offline field blackout vs online connectivity'
                : 'Browser reports offline; toggle simulator'
            }
          >
            {isEffectiveOnline ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                <span>Network: ONLINE</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-rose-400" />
                <span>Network: {isSimulatedOnline ? 'BROWSER OFFLINE' : 'SIMULATED OFFLINE'}</span>
              </>
            )}
          </button>

          {/* Demo Controls Drawer Button */}
          <button
            type="button"
            onClick={onOpenDemoDrawer}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Demo Controls
          </button>
        </div>
      </div>
    </header>
  );
};
