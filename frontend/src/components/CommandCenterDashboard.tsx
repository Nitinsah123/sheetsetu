import {
  CheckCircle2,
  GitCompareArrows,
  LayoutGrid,
  MapPin,
  ShieldAlert,
  Sparkles,
  Table2,
  ThermometerSnowflake,
  Users,
  Zap,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { HUB_OPTIONS } from '../lib/scoring';
import {
  RaceSimulationResult,
  ReliefRequestRecord,
  RequestStatus,
} from '../types/relief';
import { StatusBadge, UrgencyBadge } from './StatusBadge';

interface CommandCenterDashboardProps {
  requests: ReliefRequestRecord[];
  isEffectiveOnline: boolean;
  claimingKey: string | null;
  racingKey: string | null;
  lastRaceResult: RaceSimulationResult | null;
  onClaimRequest: (idempotencyKey: string, hubId: string) => Promise<void>;
  onSimulateRace: (idempotencyKey: string) => Promise<void>;
}

type ViewMode = 'cards' | 'table';
type FilterStatus = 'ALL' | RequestStatus;

export const CommandCenterDashboard: React.FC<CommandCenterDashboardProps> = ({
  requests,
  isEffectiveOnline,
  claimingKey,
  racingKey,
  lastRaceResult,
  onClaimRequest,
  onSimulateRace,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('cards');
  const [selectedHub, setSelectedHub] = useState<string>('Hub-Alpha');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('ALL');

  const topOpenRequest = useMemo(
    () => requests.find((r) => r.status === 'OPEN'),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    if (statusFilter === 'ALL') return requests;
    return requests.filter((r) => r.status === statusFilter);
  }, [requests, statusFilter]);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-surface-900/95 p-4 shadow-xl">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <Sparkles className="h-4 w-4 text-cyan-400" />
              Command Center &amp; Priority Dispatch Queue
            </h2>
            <p className="text-xs text-slate-400">
              Sorted dynamically by priority score • Atomic claiming via DynamoDB{' '}
              <code className="text-cyan-300">#s = :open</code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedHub}
              onChange={(e) => setSelectedHub(e.target.value)}
              className="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 outline-none focus:border-cyan-500"
              aria-label="Acting Relief Hub"
            >
              {HUB_OPTIONS.map((hub) => (
                <option key={hub} value={hub}>
                  Acting as: {hub}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!topOpenRequest || !isEffectiveOnline || racingKey !== null}
              onClick={() => topOpenRequest && onSimulateRace(topOpenRequest.idempotencyKey)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-gradient-to-r from-amber-500/20 to-rose-500/20 px-3 py-1.5 text-xs font-bold text-amber-100 transition hover:from-amber-500/30 hover:to-rose-500/30 disabled:cursor-not-allowed disabled:opacity-40"
              title="Fires Hub-Alpha and Hub-Beta POST /claim simultaneously via Promise.all"
            >
              <Zap className="h-3.5 w-3.5 text-amber-300" />
              {racingKey
                ? 'Racing Hubs...'
                : 'Simulate 2 Hubs Claiming Simultaneously'}
            </button>

            <div className="inline-flex rounded-lg border border-slate-700 bg-surface-950 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`rounded-md p-1.5 transition ${
                  viewMode === 'cards'
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Card View"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`rounded-md p-1.5 transition ${
                  viewMode === 'table'
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Table View"
              >
                <Table2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Status Filter Strip */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {(['ALL', 'OPEN', 'CLAIMED', 'QUEUED_SQS', 'ESCALATED', 'DLQ_FAILED'] as FilterStatus[]).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition ${
                  statusFilter === st
                    ? 'border-cyan-500/60 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-800 bg-surface-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                {st}
              </button>
            )
          )}
        </div>

        {/* Race-Condition Result Visualizer */}
        {lastRaceResult && (
          <div className="mt-3 rounded-xl border border-slate-700/90 bg-surface-950/90 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 font-bold text-slate-200">
                <GitCompareArrows className="h-4 w-4 text-amber-400" />
                Concurrent Race Outcome — {lastRaceResult.district}, {lastRaceResult.state}
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                Promise.all @ {new Date(lastRaceResult.timestamp).toLocaleTimeString()}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[lastRaceResult.alpha, lastRaceResult.beta].map((res) => {
                const won = res.httpStatus === 200;
                return (
                  <div
                    key={res.hubId}
                    className={`flex items-start gap-2 rounded-lg border p-2.5 ${
                      won
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                        : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    {won ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-mono text-xs font-bold">
                        <span>{res.hubId}</span>
                        <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px]">
                          HTTP {res.httpStatus}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] opacity-90">{res.message}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Cards View vs Table View */}
        {filteredRequests.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
            No relief requests match filter <span className="font-mono">{statusFilter}</span>.
          </div>
        ) : viewMode === 'cards' ? (
          <div className="mt-4 grid grid-cols-1 gap-3 xl:grid-cols-2">
            {filteredRequests.map((req) => {
              const isClaiming = claimingKey === req.idempotencyKey;
              const isRacing = racingKey === req.idempotencyKey;
              const canClaim = req.status === 'OPEN' && isEffectiveOnline;

              return (
                <article
                  key={req.idempotencyKey}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-surface-950/85 p-3.5 transition hover:border-slate-700"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <UrgencyBadge urgency={req.urgency} />
                          <span className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[11px] font-medium text-slate-200">
                            {req.category}
                          </span>
                          <StatusBadge status={req.status} />
                        </div>
                        <h3 className="mt-2 truncate text-sm font-bold text-white">
                          {req.district}
                        </h3>
                        <p className="flex items-center gap-1 text-xs text-slate-400">
                          <MapPin className="h-3 w-3 text-cyan-400" />
                          {req.state}
                          {req.coordinates ? ` • ${req.coordinates}` : ''}
                        </p>
                      </div>

                      <div className="shrink-0 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-center">
                        <div className="text-[10px] font-semibold uppercase text-cyan-300">
                          Score
                        </div>
                        <div className="font-mono text-lg font-extrabold text-white">
                          {req.priorityScore}
                        </div>
                      </div>
                    </div>

                    <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-300">
                      {req.notes || 'Field relief request logged via SheetSetu mesh.'}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1 text-slate-200">
                        <Users className="h-3 w-3 text-sky-400" />
                        {req.strandedCount} stranded
                      </span>
                      <span className="inline-flex items-center gap-1 text-cyan-300">
                        <ThermometerSnowflake className="h-3 w-3" />
                        {req.tempC}°C
                      </span>
                      <span className="text-slate-500">
                        Routed: <strong className="text-slate-300">{req.assignedHubId}</strong>
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900/80 px-2.5 py-1.5 font-mono text-[10px] text-slate-500">
                      <span title={req.idempotencyKey}>
                        PK: {req.idempotencyKey.slice(0, 20)}…
                      </span>
                      <span>
                        +{req.scoreBreakdown.medicalBonus}M / +{req.scoreBreakdown.urgencyPoints}U / +
                        {req.scoreBreakdown.strandedPoints}S / +{req.scoreBreakdown.coldPoints}C
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/90 pt-3">
                    {req.status === 'CLAIMED' ? (
                      <div className="flex w-full items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                          <CheckCircle2 className="h-4 w-4" />
                          Dispatched by {req.hubId}
                        </span>
                        <button
                          type="button"
                          disabled={!isEffectiveOnline || isClaiming}
                          onClick={() => onClaimRequest(req.idempotencyKey, 'Hub-Beta')}
                          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-45"
                          title="Attempt a conflicting claim to verify 409 Conflict guard"
                        >
                          Test 409 Conflict
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={!canClaim || isClaiming || isRacing}
                          onClick={() => onClaimRequest(req.idempotencyKey, selectedHub)}
                          className="flex-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isClaiming ? 'Claiming...' : `Claim (${selectedHub})`}
                        </button>
                        <button
                          type="button"
                          disabled={!canClaim || isClaiming || isRacing}
                          onClick={() => onSimulateRace(req.idempotencyKey)}
                          className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                          title="Fire Hub-Alpha and Hub-Beta simultaneously"
                        >
                          {isRacing ? 'Racing...' : '2-Hub Race'}
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-surface-950 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">Score</th>
                  <th className="px-3 py-2.5">Location</th>
                  <th className="px-3 py-2.5">Need</th>
                  <th className="px-3 py-2.5">Impact</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Hub / Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 bg-surface-950/60">
                {filteredRequests.map((req) => {
                  const canClaim = req.status === 'OPEN' && isEffectiveOnline;
                  return (
                    <tr key={req.idempotencyKey} className="hover:bg-slate-900/60">
                      <td className="px-3 py-2.5 font-mono text-sm font-bold text-cyan-300">
                        {req.priorityScore}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-100">{req.district}</div>
                        <div className="text-[11px] text-slate-400">{req.state}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <UrgencyBadge urgency={req.urgency} />
                          <span className="text-slate-300">{req.category}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-300">
                        {req.strandedCount} ppl • {req.tempC}°C
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={req.status} />
                      </td>
                      <td className="px-3 py-2.5">
                        {req.status === 'CLAIMED' ? (
                          <span className="font-mono text-[11px] text-emerald-300">
                            {req.hubId}
                          </span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!canClaim || claimingKey === req.idempotencyKey}
                              onClick={() => onClaimRequest(req.idempotencyKey, selectedHub)}
                              className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-200 disabled:opacity-40"
                            >
                              Claim
                            </button>
                            <button
                              type="button"
                              disabled={!canClaim || racingKey === req.idempotencyKey}
                              onClick={() => onSimulateRace(req.idempotencyKey)}
                              className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-200 disabled:opacity-40"
                            >
                              Race
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
