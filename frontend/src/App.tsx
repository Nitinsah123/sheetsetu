import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CommandCenterDashboard } from './components/CommandCenterDashboard';
import { DemoControlsDrawer } from './components/DemoControlsDrawer';
import { Header } from './components/Header';
import { KpiStrip } from './components/KpiStrip';
import { LocalQueuePanel } from './components/LocalQueuePanel';
import { SosRequestForm } from './components/SosRequestForm';
import { TelemetryPanel } from './components/TelemetryPanel';
import { ToastContainer } from './components/ToastContainer';
import {
  checkBackendHealth,
  claimReliefRequest,
  fetchDashboardData,
  resetDemoBackend,
  simulateStepFunctionsEscalation,
  submitReliefRequest,
} from './lib/api';
import { generateDeterministicIdempotencyKey } from './lib/crypto';
import { calculatePriorityScore } from './lib/scoring';
import {
  StorageBackendKind,
  clearAllOfflineQueue,
  loadLastSubmittedRequest,
  loadOfflineQueue,
  saveLastSubmittedRequest,
  upsertQueueItem,
} from './lib/storage';
import {
  AuditEventSource,
  AuditLogEntry,
  DashboardKPIs,
  LastSubmittedRequest,
  QueuedOfflineItem,
  RaceSimulationResult,
  ReliefRequestPayload,
  ReliefRequestRecord,
  ToastNotification,
} from './types/relief';

const EMPTY_KPIS: DashboardKPIs = {
  pendingRequests: 0,
  criticalAlerts: 0,
  duplicateRequestsBlocked: 0,
  doubleDispatchesPrevented: 0,
  claimedRequests: 0,
  escalatedRequests: 0,
  dlqMessages: 0,
  totalRequests: 0,
};

const SIM_ONLINE_STORAGE_KEY = 'sheetsetu_sim_online_v1';

function readInitialSimulatedOnline(): boolean {
  try {
    const raw = window.localStorage.getItem(SIM_ONLINE_STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function App() {
  const [isSimulatedOnline, setIsSimulatedOnline] = useState<boolean>(readInitialSimulatedOnline);
  const [queueHydrated, setQueueHydrated] = useState<boolean>(false);
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const isEffectiveOnline = isSimulatedOnline && browserOnline;

  const [requests, setRequests] = useState<ReliefRequestRecord[]>([]);
  const [backendAuditLogs, setBackendAuditLogs] = useState<AuditLogEntry[]>([]);
  const [localTelemetry, setLocalTelemetry] = useState<AuditLogEntry[]>([]);
  const [kpis, setKpis] = useState<DashboardKPIs>(EMPTY_KPIS);

  const [offlineQueue, setOfflineQueue] = useState<QueuedOfflineItem[]>([]);
  const [storageBackend, setStorageBackend] = useState<StorageBackendKind>('IndexedDB');
  const [lastSubmitted, setLastSubmitted] = useState<LastSubmittedRequest | null>(null);

  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [backoffSeconds, setBackoffSeconds] = useState<number | null>(null);
  const [backendHealthy, setBackendHealthy] = useState<boolean>(true);
  const [backendService, setBackendService] = useState<string>('sheetsetu-local-mirror');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);
  const [claimingKey, setClaimingKey] = useState<string | null>(null);
  const [racingKey, setRacingKey] = useState<string | null>(null);
  const [lastRaceResult, setLastRaceResult] = useState<RaceSimulationResult | null>(null);
  const [demoDrawerOpen, setDemoDrawerOpen] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);

  const syncLockRef = useRef<boolean>(false);
  const retryTimerRef = useRef<number | null>(null);
  const offlineQueueRef = useRef<QueuedOfflineItem[]>(offlineQueue);
  offlineQueueRef.current = offlineQueue;

  const isEffectiveOnlineRef = useRef<boolean>(isEffectiveOnline);
  isEffectiveOnlineRef.current = isEffectiveOnline;

  const addToast = useCallback(
    (tone: ToastNotification['tone'], title: string, detail: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ id, tone, title, detail }, ...prev].slice(0, 4));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushLocalTelemetry = useCallback(
    (params: {
      source?: AuditEventSource;
      action: string;
      httpStatus?: number;
      idempotencyKey?: string;
      message: string;
    }) => {
      const entry: AuditLogEntry = {
        eventId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        source: params.source ?? 'PWA',
        action: params.action,
        httpStatus: params.httpStatus,
        idempotencyKey: params.idempotencyKey,
        message: params.message,
      };
      setLocalTelemetry((prev) => [entry, ...prev].slice(0, 80));
    },
    []
  );

  const refreshDashboard = useCallback(async () => {
    try {
      const [dash, health] = await Promise.all([fetchDashboardData(), checkBackendHealth()]);
      setRequests(dash.requests);
      setBackendAuditLogs(dash.auditLogs);
      setKpis(dash.kpis);
      setBackendHealthy(health.ok);
      if (health.service) {
        setBackendService(health.service);
      }

      // Reconcile local queue statuses with authoritative backend state
      const backendMap = new Map(dash.requests.map((r) => [r.idempotencyKey, r]));
      const currentQueue = offlineQueueRef.current;
      let changed = false;
      const updatedQueue = currentQueue.map((q) => {
        const remote = backendMap.get(q.idempotencyKey);
        if (remote && q.status !== 'DUPLICATE_IGNORED' && q.status !== remote.status) {
          changed = true;
          const nextItem: QueuedOfflineItem = {
            ...q,
            status: remote.status,
            updatedAt: remote.updatedAt,
          };
          void upsertQueueItem(nextItem);
          return nextItem;
        }
        return q;
      });
      if (changed) {
        offlineQueueRef.current = updatedQueue;
        setOfflineQueue(updatedQueue);
      }
    } catch {
      setBackendHealthy(false);
    }
  }, []);

  // Load persisted IndexedDB queue + last submitted request on mount
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [{ items, backend }, storedLast] = await Promise.all([
        loadOfflineQueue(),
        loadLastSubmittedRequest(),
      ]);
      if (!mounted) return;
      offlineQueueRef.current = items;
      setOfflineQueue(items);
      setStorageBackend(backend);
      if (storedLast) {
        setLastSubmitted(storedLast);
      }
      setQueueHydrated(true);
      await refreshDashboard();
    })();
    return () => {
      mounted = false;
    };
  }, [refreshDashboard]);

  // Listen to real browser online/offline transitions
  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Poll dashboard periodically while online so SQS -> OPEN & escalations reflect automatically
  useEffect(() => {
    if (!isEffectiveOnline) return;
    const interval = window.setInterval(() => {
      void refreshDashboard();
    }, 3500);
    return () => window.clearInterval(interval);
  }, [isEffectiveOnline, refreshDashboard]);

  const updateLocalQueueState = useCallback(async (updated: QueuedOfflineItem) => {
    const backend = await upsertQueueItem(updated);
    setStorageBackend(backend);
    const prev = offlineQueueRef.current;
    const exists = prev.some((i) => i.idempotencyKey === updated.idempotencyKey);
    const next = exists
      ? prev.map((i) => (i.idempotencyKey === updated.idempotencyKey ? updated : i))
      : [updated, ...prev];
    offlineQueueRef.current = next;
    setOfflineQueue(next);
  }, []);

  const runSyncEngine = useCallback(async () => {
    if (!isEffectiveOnlineRef.current || syncLockRef.current) return;

    const now = Date.now();
    const candidates = offlineQueueRef.current.filter(
      (item) =>
        item.status === 'QUEUED_OFFLINE' && (!item.nextRetryAt || item.nextRetryAt <= now)
    );
    if (candidates.length === 0) {
      setBackoffSeconds(null);
      return;
    }

    syncLockRef.current = true;
    setIsSyncing(true);
    setBackoffSeconds(null);

    let earliestNextRetry: number | null = null;

    try {
      // Oldest queued first (FIFO)
      for (const item of [...candidates].reverse()) {
        if (!isEffectiveOnlineRef.current) break;

        const syncingItem: QueuedOfflineItem = {
          ...item,
          status: 'SYNCING',
          updatedAt: new Date().toISOString(),
        };
        await updateLocalQueueState(syncingItem);

        try {
          const { httpStatus, data } = await submitReliefRequest({
            ...item.payload,
            idempotencyKey: item.idempotencyKey,
          });

          const nextStatus =
            data.status === 'DUPLICATE_IGNORED' ? 'DUPLICATE_IGNORED' : 'QUEUED_SQS';

          await updateLocalQueueState({
            ...syncingItem,
            status: nextStatus,
            lastError: undefined,
            nextRetryAt: undefined,
            updatedAt: new Date().toISOString(),
          });

          const lastEntry: LastSubmittedRequest = {
            idempotencyKey: item.idempotencyKey,
            payload: item.payload,
            submittedAt: new Date().toISOString(),
          };
          await saveLastSubmittedRequest(lastEntry);
          setLastSubmitted(lastEntry);

          pushLocalTelemetry({
            action: nextStatus === 'DUPLICATE_IGNORED' ? 'DUPLICATE_IGNORED' : 'OFFLINE_SYNCED',
            httpStatus,
            idempotencyKey: item.idempotencyKey,
            message: `Auto-synced ${item.payload.district} from ${storageBackend} -> ${nextStatus}.`,
          });

          addToast(
            nextStatus === 'DUPLICATE_IGNORED' ? 'warning' : 'success',
            `Synced: ${item.payload.district}`,
            `HTTP ${httpStatus} — ${nextStatus}`
          );
        } catch (err) {
          const nextAttempt = item.retryCount + 1;
          const delayMs = Math.min(16000, 1000 * 2 ** (nextAttempt - 1));
          const nextRetryAt = Date.now() + delayMs;
          earliestNextRetry =
            earliestNextRetry === null ? delayMs : Math.min(earliestNextRetry, delayMs);

          const message = err instanceof Error ? err.message : 'Network sync failure';
          await updateLocalQueueState({
            ...syncingItem,
            status: 'QUEUED_OFFLINE',
            retryCount: nextAttempt,
            nextRetryAt,
            lastError: message,
            updatedAt: new Date().toISOString(),
          });

          pushLocalTelemetry({
            action: 'SYNC_BACKOFF_RETRY',
            httpStatus: 503,
            idempotencyKey: item.idempotencyKey,
            message: `Sync failed (${message}); exponential backoff retry #${nextAttempt} in ${Math.round(delayMs / 1000)}s.`,
          });
        }
      }
    } finally {
      syncLockRef.current = false;
      setIsSyncing(false);

      if (earliestNextRetry !== null && isEffectiveOnlineRef.current) {
        const secs = Math.max(1, Math.round(earliestNextRetry / 1000));
        setBackoffSeconds(secs);
        if (retryTimerRef.current) {
          window.clearTimeout(retryTimerRef.current);
        }
        retryTimerRef.current = window.setTimeout(() => {
          void runSyncEngine();
        }, earliestNextRetry);
      }

      if (isEffectiveOnlineRef.current) {
        await refreshDashboard();
        window.setTimeout(() => {
          void refreshDashboard();
        }, 420);
      }
    }
  }, [addToast, pushLocalTelemetry, refreshDashboard, storageBackend, updateLocalQueueState]);

  // Trigger Auto-Sync whenever network is Online after IndexedDB hydration
  useEffect(() => {
    if (!queueHydrated) return;
    if (isEffectiveOnline) {
      void runSyncEngine();
    } else if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
      setBackoffSeconds(null);
    }
  }, [isEffectiveOnline, queueHydrated, runSyncEngine]);

  const handleToggleSimulatedOnline = useCallback(() => {
    setIsSimulatedOnline((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIM_ONLINE_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      pushLocalTelemetry({
        action: next ? 'NETWORK_ONLINE' : 'NETWORK_OFFLINE',
        message: next
          ? 'Network restored ONLINE — Auto-Sync Engine draining durable local queue.'
          : 'Network switched OFFLINE — SOS submissions buffering locally in IndexedDB.',
      });
      addToast(
        next ? 'info' : 'warning',
        next ? 'Mesh Network Restored' : 'Offline Blackout Simulated',
        next
          ? 'Checking IndexedDB queue for pending SOS packets...'
          : 'Requests will persist locally with SHA-256 keys until online.'
      );
      return next;
    });
  }, [addToast, pushLocalTelemetry]);

  const handleSubmitSos = useCallback(
    async (payload: ReliefRequestPayload) => {
      setIsSubmitting(true);
      try {
        const idempotencyKey = await generateDeterministicIdempotencyKey(payload);
        const { priorityScore, scoreBreakdown } = calculatePriorityScore(
          payload.category,
          payload.urgency,
          payload.strandedCount,
          payload.tempC
        );

        const nowIso = new Date().toISOString();
        const baseQueueItem: QueuedOfflineItem = {
          idempotencyKey,
          payload,
          status: isEffectiveOnline ? 'SYNCING' : 'QUEUED_OFFLINE',
          priorityScore,
          scoreBreakdown,
          retryCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await updateLocalQueueState(baseQueueItem);

        // Always persist lastSubmitted so Replay works cleanly
        const lastEntry: LastSubmittedRequest = {
          idempotencyKey,
          payload,
          submittedAt: nowIso,
        };
        await saveLastSubmittedRequest(lastEntry);
        setLastSubmitted(lastEntry);

        if (!isEffectiveOnline) {
          pushLocalTelemetry({
            action: 'QUEUED_OFFLINE',
            idempotencyKey,
            message: `Saved ${payload.district} (${payload.category}, score ${priorityScore}) to ${storageBackend} offline queue.`,
          });
          addToast(
            'warning',
            'Saved Offline in IndexedDB',
            `${payload.district} queued with SHA-256 key ${idempotencyKey.slice(0, 12)}…`
          );
          return;
        }

        try {
          const { httpStatus, data } = await submitReliefRequest({
            ...payload,
            idempotencyKey,
          });
          const status =
            data.status === 'DUPLICATE_IGNORED' ? 'DUPLICATE_IGNORED' : 'QUEUED_SQS';

          await updateLocalQueueState({
            ...baseQueueItem,
            status,
            updatedAt: new Date().toISOString(),
          });

          pushLocalTelemetry({
            action: status,
            httpStatus,
            idempotencyKey,
            message: `Submitted ${payload.district} -> HTTP ${httpStatus} ${status}.`,
          });

          addToast(
            status === 'DUPLICATE_IGNORED' ? 'warning' : 'success',
            `${httpStatus} ${status}`,
            `${payload.district} buffered to SQS (Score ${priorityScore}).`
          );

          await refreshDashboard();
          window.setTimeout(() => {
            void refreshDashboard();
          }, 400);
        } catch (err) {
          // Graceful automatic fallback to offline queue if API is unreachable
          const errMsg = err instanceof Error ? err.message : 'Backend unreachable';
          await updateLocalQueueState({
            ...baseQueueItem,
            status: 'QUEUED_OFFLINE',
            retryCount: 1,
            nextRetryAt: Date.now() + 2000,
            lastError: errMsg,
            updatedAt: new Date().toISOString(),
          });
          pushLocalTelemetry({
            action: 'FALLBACK_QUEUED_OFFLINE',
            httpStatus: 503,
            idempotencyKey,
            message: `API unreachable (${errMsg}); persisted ${payload.district} safely in ${storageBackend}.`,
          });
          addToast(
            'warning',
            'Backend Unreachable — Queued Locally',
            'Persisted in IndexedDB for exponential backoff retry.'
          );
          window.setTimeout(() => {
            void runSyncEngine();
          }, 2000);
        }
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      addToast,
      isEffectiveOnline,
      pushLocalTelemetry,
      refreshDashboard,
      runSyncEngine,
      storageBackend,
      updateLocalQueueState,
    ]
  );

  const handleReplayLastRequest = useCallback(async () => {
    if (!lastSubmitted) return;
    setIsReplaying(true);
    try {
      const { httpStatus, data } = await submitReliefRequest({
        ...lastSubmitted.payload,
        idempotencyKey: lastSubmitted.idempotencyKey,
      });

      const isDuplicate = data.status === 'DUPLICATE_IGNORED';
      pushLocalTelemetry({
        action: data.status,
        httpStatus,
        idempotencyKey: lastSubmitted.idempotencyKey,
        message: isDuplicate
          ? `Replay returned HTTP ${httpStatus} — DUPLICATE_IGNORED (no duplicate record created).`
          : `Replay returned HTTP ${httpStatus} — ${data.status}.`,
      });

      addToast(
        isDuplicate ? 'info' : 'success',
        `HTTP ${httpStatus} — ${data.status}`,
        isDuplicate
          ? `Idempotency key ${lastSubmitted.idempotencyKey.slice(0, 14)}… suppressed duplicate dispatch.`
          : `Replayed request ${lastSubmitted.payload.district}.`
      );

      await refreshDashboard();
    } catch (err) {
      addToast(
        'error',
        'Replay Failed',
        err instanceof Error ? err.message : 'Unable to reach backend'
      );
    } finally {
      setIsReplaying(false);
    }
  }, [addToast, lastSubmitted, pushLocalTelemetry, refreshDashboard]);

  const handleClaimRequest = useCallback(
    async (idempotencyKey: string, hubId: string) => {
      setClaimingKey(idempotencyKey);
      try {
        const result = await claimReliefRequest(idempotencyKey, hubId);
        const won = result.httpStatus === 200;

        pushLocalTelemetry({
          source: 'API_GW',
          action: won ? 'CLAIM_ACCEPTED' : 'CLAIM_CONFLICT',
          httpStatus: result.httpStatus,
          idempotencyKey,
          message: result.data.message,
        });

        addToast(
          won ? 'success' : 'error',
          won ? `200 OK — CLAIMED (${hubId})` : `409 Conflict — Double Dispatch Prevented`,
          result.data.message
        );

        await refreshDashboard();
      } catch (err) {
        addToast(
          'error',
          'Claim Request Failed',
          err instanceof Error ? err.message : 'Unknown error'
        );
      } finally {
        setClaimingKey(null);
      }
    },
    [addToast, pushLocalTelemetry, refreshDashboard]
  );

  const handleSimulateRace = useCallback(
    async (idempotencyKey: string) => {
      setRacingKey(idempotencyKey);
      const target = requests.find((r) => r.idempotencyKey === idempotencyKey);
      try {
        const [alphaRes, betaRes] = await Promise.all([
          claimReliefRequest(idempotencyKey, 'Hub-Alpha'),
          claimReliefRequest(idempotencyKey, 'Hub-Beta'),
        ]);

        setLastRaceResult({
          idempotencyKey,
          district: target?.district ?? idempotencyKey.slice(0, 12),
          state: target?.state ?? 'India',
          timestamp: new Date().toISOString(),
          alpha: {
            hubId: 'Hub-Alpha',
            httpStatus: alphaRes.httpStatus,
            status: alphaRes.data.status,
            message: alphaRes.data.message,
          },
          beta: {
            hubId: 'Hub-Beta',
            httpStatus: betaRes.httpStatus,
            status: betaRes.data.status,
            message: betaRes.data.message,
          },
        });

        const winner = alphaRes.httpStatus === 200 ? alphaRes : betaRes;
        const loser = alphaRes.httpStatus === 409 ? alphaRes : betaRes;

        addToast(
          'success',
          `${winner.httpStatus} OK — CLAIMED (${winner.data.hubId})`,
          `Won DynamoDB ConditionExpression (#s = :open) on ${target?.district ?? 'request'}.`
        );
        addToast(
          'error',
          `${loser.httpStatus} Conflict — Double Dispatch Prevented (${loser.data.hubId})`,
          loser.data.message
        );

        pushLocalTelemetry({
          source: 'PWA',
          action: 'RACE_CONDITION_SIMULATED',
          idempotencyKey,
          message: `Fired parallel Promise.all claims (Hub-Alpha -> ${alphaRes.httpStatus}, Hub-Beta -> ${betaRes.httpStatus}).`,
        });

        await refreshDashboard();
      } catch (err) {
        addToast(
          'error',
          'Race Simulation Failed',
          err instanceof Error ? err.message : 'Unable to reach backend'
        );
      } finally {
        setRacingKey(null);
      }
    },
    [addToast, pushLocalTelemetry, refreshDashboard, requests]
  );

  const handleSimulateEscalation = useCallback(
    async (idempotencyKey: string) => {
      try {
        const res = await simulateStepFunctionsEscalation(idempotencyKey);
        addToast('warning', 'Step Functions Escalated via SNS', res.message);
        await refreshDashboard();
      } catch (err) {
        addToast(
          'error',
          'Escalation Simulation Failed',
          err instanceof Error ? err.message : 'Unknown error'
        );
      }
    },
    [addToast, refreshDashboard]
  );

  const handleSimulateDlqPoison = useCallback(async () => {
    const poisonPayload: ReliefRequestPayload = {
      state: 'Ladakh',
      district: 'Drass Poison-Test Sector',
      category: 'Fuel',
      urgency: 'High',
      strandedCount: 5,
      tempC: -14,
      notes: '[SIMULATE_DLQ] Intentional poison payload to demonstrate SQS maxReceiveCount=3 -> SheetSetuDLQ',
      clientCreatedAt: new Date().toISOString(),
      simulateDlq: true,
    };

    const key = await generateDeterministicIdempotencyKey(poisonPayload);
    const { httpStatus } = await submitReliefRequest({
      ...poisonPayload,
      idempotencyKey: key,
    });
    addToast(
      'warning',
      `HTTP ${httpStatus} — Poison Message Enqueued`,
      'Watch telemetry: SQS consumer retries 3x before redriving to SheetSetuDLQ.'
    );
    await refreshDashboard();
    window.setTimeout(() => void refreshDashboard(), 500);
    window.setTimeout(() => void refreshDashboard(), 1100);
  }, [addToast, refreshDashboard]);

  const handleResetDemo = useCallback(async () => {
    try {
      const data = await resetDemoBackend();
      setRequests(data.requests);
      setBackendAuditLogs(data.auditLogs);
      setKpis(data.kpis);
      setLastRaceResult(null);
      addToast('info', 'Demo Reset Complete', 'Restored 5 winter cut-off seed requests.');
    } catch (err) {
      addToast(
        'error',
        'Reset Failed',
        err instanceof Error ? err.message : 'Unable to reset backend'
      );
    }
  }, [addToast]);

  const handleClearQueue = useCallback(async () => {
    await clearAllOfflineQueue();
    offlineQueueRef.current = [];
    setOfflineQueue([]);
    pushLocalTelemetry({
      action: 'LOCAL_QUEUE_CLEARED',
      message: `Cleared local ${storageBackend} queue items.`,
    });
  }, [pushLocalTelemetry, storageBackend]);

  const offlinePendingCount = useMemo(
    () =>
      offlineQueue.filter(
        (item) => item.status === 'QUEUED_OFFLINE' || item.status === 'SYNCING'
      ).length,
    [offlineQueue]
  );

  const combinedTelemetry = useMemo(
    () =>
      [...localTelemetry, ...backendAuditLogs].sort((a, b) =>
        b.timestamp.localeCompare(a.timestamp)
      ),
    [localTelemetry, backendAuditLogs]
  );

  const topOpenRequest = useMemo(
    () => requests.find((r) => r.status === 'OPEN'),
    [requests]
  );

  return (
    <div className="min-h-screen text-slate-100">
      <Header
        isEffectiveOnline={isEffectiveOnline}
        isSimulatedOnline={isSimulatedOnline}
        browserOnline={browserOnline}
        onToggleSimulatedOnline={handleToggleSimulatedOnline}
        isSyncing={isSyncing}
        offlinePendingCount={offlinePendingCount}
        backoffSeconds={backoffSeconds}
        backendHealthy={backendHealthy}
        backendService={backendService}
        onOpenDemoDrawer={() => setDemoDrawerOpen(true)}
      />

      <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-5 sm:px-6">
        <KpiStrip kpis={kpis} offlineQueueSize={offlinePendingCount} />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Column: Offline-First Volunteer PWA */}
          <div className="space-y-5 lg:col-span-5 xl:col-span-4">
            <SosRequestForm
              isEffectiveOnline={isEffectiveOnline}
              isSubmitting={isSubmitting}
              isReplaying={isReplaying}
              lastSubmitted={lastSubmitted}
              onSubmit={handleSubmitSos}
              onReplayLast={handleReplayLastRequest}
            />
            <LocalQueuePanel
              items={offlineQueue}
              storageBackend={storageBackend}
              isEffectiveOnline={isEffectiveOnline}
              isSyncing={isSyncing}
              onSyncNow={() => void runSyncEngine()}
              onClearQueue={() => void handleClearQueue()}
            />
          </div>

          {/* Right Column: Command Center & Live Telemetry */}
          <div className="space-y-5 lg:col-span-7 xl:col-span-8">
            <CommandCenterDashboard
              requests={requests}
              isEffectiveOnline={isEffectiveOnline}
              claimingKey={claimingKey}
              racingKey={racingKey}
              lastRaceResult={lastRaceResult}
              onClaimRequest={handleClaimRequest}
              onSimulateRace={handleSimulateRace}
            />
            <TelemetryPanel logs={combinedTelemetry} />
          </div>
        </div>
      </main>

      <DemoControlsDrawer
        isOpen={demoDrawerOpen}
        onClose={() => setDemoDrawerOpen(false)}
        isEffectiveOnline={isEffectiveOnline}
        lastSubmitted={lastSubmitted}
        topOpenRequest={topOpenRequest}
        onToggleOffline={handleToggleSimulatedOnline}
        onReplayLast={handleReplayLastRequest}
        onSimulateRace={handleSimulateRace}
        onSimulateEscalation={handleSimulateEscalation}
        onSimulateDlqPoison={handleSimulateDlqPoison}
        onResetDemo={handleResetDemo}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
