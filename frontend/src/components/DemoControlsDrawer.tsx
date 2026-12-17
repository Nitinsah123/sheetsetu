import {
  AlertOctagon,
  BellRing,
  GitBranch,
  Repeat,
  RotateCcw,
  Skull,
  X,
  Zap,
} from 'lucide-react';
import React from 'react';
import { LastSubmittedRequest, ReliefRequestRecord } from '../types/relief';

interface DemoControlsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  isEffectiveOnline: boolean;
  lastSubmitted: LastSubmittedRequest | null;
  topOpenRequest: ReliefRequestRecord | undefined;
  onToggleOffline: () => void;
  onReplayLast: () => Promise<void>;
  onSimulateRace: (idempotencyKey: string) => Promise<void>;
  onSimulateEscalation: (idempotencyKey: string) => Promise<void>;
  onSimulateDlqPoison: () => Promise<void>;
  onResetDemo: () => Promise<void>;
}

export const DemoControlsDrawer: React.FC<DemoControlsDrawerProps> = ({
  isOpen,
  onClose,
  isEffectiveOnline,
  lastSubmitted,
  topOpenRequest,
  onToggleOffline,
  onReplayLast,
  onSimulateRace,
  onSimulateEscalation,
  onSimulateDlqPoison,
  onResetDemo,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-800 bg-surface-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-white">Judge &amp; Reviewer Demo Controls</h2>
            <p className="text-xs text-slate-400">
              Interactive distributed-systems stress scenarios
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
          {/* 1. Network Toggle */}
          <div className="rounded-xl border border-slate-800 bg-surface-950/90 p-3.5">
            <div className="font-bold text-slate-100">1. Offline-First Mesh Toggle</div>
            <p className="mt-1 text-slate-400">
              Simulate field connectivity blackout (IndexedDB buffering + exponential backoff auto-sync on recovery).
            </p>
            <button
              type="button"
              onClick={onToggleOffline}
              className="mt-2.5 w-full rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 font-semibold text-cyan-200 hover:bg-cyan-500/25"
            >
              Switch to {isEffectiveOnline ? 'OFFLINE Mode' : 'ONLINE Mode (Trigger Auto-Sync)'}
            </button>
          </div>

          {/* 2. Idempotency Replay */}
          <div className="rounded-xl border border-slate-800 bg-surface-950/90 p-3.5">
            <div className="flex items-center gap-1.5 font-bold text-violet-200">
              <Repeat className="h-3.5 w-3.5 text-violet-400" />
              2. SHA-256 Idempotency Replay
            </div>
            <p className="mt-1 text-slate-400">
              Re-sends last submitted payload with identical SHA-256 key; backend returns{' '}
              <code className="text-violet-300">200 OK — DUPLICATE_IGNORED</code>.
            </p>
            <button
              type="button"
              disabled={!lastSubmitted || !isEffectiveOnline}
              onClick={onReplayLast}
              className="mt-2.5 w-full rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-2 font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
            >
              Replay Last Request
            </button>
          </div>

          {/* 3. Race Condition */}
          <div className="rounded-xl border border-slate-800 bg-surface-950/90 p-3.5">
            <div className="flex items-center gap-1.5 font-bold text-amber-200">
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              3. Concurrent Hub Race Condition
            </div>
            <p className="mt-1 text-slate-400">
              Fires <code className="text-amber-300">Hub-Alpha</code> &amp;{' '}
              <code className="text-amber-300">Hub-Beta</code> via <code className="text-amber-300">Promise.all</code>{' '}
              against DynamoDB <code className="text-amber-300">#s = :open</code>.
            </p>
            <button
              type="button"
              disabled={!topOpenRequest || !isEffectiveOnline}
              onClick={() => topOpenRequest && onSimulateRace(topOpenRequest.idempotencyKey)}
              className="mt-2.5 w-full rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              Simulate 2 Hubs Claiming Simultaneously
            </button>
          </div>

          {/* 4. Step Functions 10m WaitForAck -> EscalateViaSNS */}
          <div className="rounded-xl border border-slate-800 bg-surface-950/90 p-3.5">
            <div className="flex items-center gap-1.5 font-bold text-rose-200">
              <BellRing className="h-3.5 w-3.5 text-rose-400" />
              4. Step Functions 10m Ack Timeout → SNS
            </div>
            <p className="mt-1 text-slate-400">
              Fast-forwards <code className="text-rose-300">WaitForAck (600s)</code> on top OPEN alert, evaluates{' '}
              <code className="text-rose-300">CheckAckStatus</code>, and triggers{' '}
              <code className="text-rose-300">EscalateViaSNS</code>.
            </p>
            <button
              type="button"
              disabled={!topOpenRequest || !isEffectiveOnline}
              onClick={() => topOpenRequest && onSimulateEscalation(topOpenRequest.idempotencyKey)}
              className="mt-2.5 w-full rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-40"
            >
              Simulate 10m Timeout &amp; SNS Escalation
            </button>
          </div>

          {/* 5. SQS -> DLQ Poison Message */}
          <div className="rounded-xl border border-slate-800 bg-surface-950/90 p-3.5">
            <div className="flex items-center gap-1.5 font-bold text-red-200">
              <Skull className="h-3.5 w-3.5 text-red-400" />
              5. SQS → DLQ Redrive (maxReceiveCount: 3)
            </div>
            <p className="mt-1 text-slate-400">
              Enqueues a poison payload to <code className="text-red-300">SheetSetuSyncQueue</code> that fails 3 consumer retries and routes to{' '}
              <code className="text-red-300">SheetSetuDLQ</code>.
            </p>
            <button
              type="button"
              disabled={!isEffectiveOnline}
              onClick={onSimulateDlqPoison}
              className="mt-2.5 w-full rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 font-semibold text-red-200 hover:bg-red-500/25 disabled:opacity-40"
            >
              Inject Poison Message → SQS DLQ
            </button>
          </div>

          {/* Step Functions ASL Pipeline Summary */}
          <div className="rounded-xl border border-slate-800 bg-surface-950/60 p-3.5">
            <div className="flex items-center gap-1.5 font-bold text-slate-200">
              <GitBranch className="h-3.5 w-3.5 text-cyan-400" />
              Step Functions Dispatch State Machine
            </div>
            <div className="mt-2 space-y-1 font-mono text-[10px] text-slate-400">
              <div>1. ValidateAndScore (Lambda)</div>
              <div>2. AssignNearestHub (Regional Hub Map)</div>
              <div>3. WaitForAck (Wait: 600s / 10m)</div>
              <div>4. CheckAckStatus (DynamoDB GetItem + Choice)</div>
              <div className="text-emerald-300">   ├─ CLAIMED → Complete (Succeed)</div>
              <div className="text-rose-300">   └─ UNCLAIMED → EscalateViaSNS (Topic)</div>
            </div>
          </div>

          {/* Reset Demo */}
          <div className="pt-2">
            <button
              type="button"
              disabled={!isEffectiveOnline}
              onClick={onResetDemo}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2.5 font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Backend to 5 Winter Cut-Off Seeds
            </button>
            {!isEffectiveOnline && (
              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-amber-300">
                <AlertOctagon className="h-3.5 w-3.5" />
                Backend demo triggers require Network: ONLINE.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
