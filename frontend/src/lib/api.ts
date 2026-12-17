import {
  AuditLogEntry,
  DashboardKPIs,
  ReliefRequestPayload,
  ReliefRequestRecord,
} from '../types/relief';

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'http://localhost:4000'
).replace(/\/+$/, '');

export interface IngestResponse {
  status: 'QUEUED_SQS' | 'DUPLICATE_IGNORED';
  duplicate: boolean;
  idempotencyKey: string;
  sqsMessageId?: string;
  message?: string;
  request: ReliefRequestRecord;
}

export interface DashboardPayload {
  requests: ReliefRequestRecord[];
  auditLogs: AuditLogEntry[];
  kpis: DashboardKPIs;
  timestamp: string;
}

export interface ClaimApiResult {
  httpStatus: number;
  data: {
    status: string;
    code?: string;
    idempotencyKey: string;
    hubId: string;
    winningHubId?: string;
    currentStatus?: string;
    message: string;
    request?: ReliefRequestRecord;
  };
}

export async function submitReliefRequest(
  payload: ReliefRequestPayload & { idempotencyKey: string }
): Promise<{ httpStatus: number; data: IngestResponse }> {
  const response = await fetch(`${API_BASE_URL}/requests`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Idempotency-Key': payload.idempotencyKey,
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json()) as IngestResponse & { error?: string };
  if (!response.ok && response.status !== 200) {
    throw new Error(data.error || `HTTP ${response.status} while submitting request`);
  }

  return {
    httpStatus: response.status,
    data,
  };
}

export async function fetchDashboardData(): Promise<DashboardPayload> {
  const response = await fetch(`${API_BASE_URL}/requests`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching relief dashboard`);
  }
  return (await response.json()) as DashboardPayload;
}

export async function claimReliefRequest(
  idempotencyKey: string,
  hubId: string
): Promise<ClaimApiResult> {
  const response = await fetch(
    `${API_BASE_URL}/requests/${encodeURIComponent(idempotencyKey)}/claim`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hubId }),
    }
  );
  const data = await response.json();
  return {
    httpStatus: response.status,
    data,
  };
}

export async function checkBackendHealth(): Promise<{
  ok: boolean;
  service?: string;
}> {
  const response = await fetch(`${API_BASE_URL}/health`);
  if (!response.ok) {
    return { ok: false };
  }
  const data = (await response.json()) as { status?: string; service?: string };
  return { ok: data.status === 'ok', service: data.service };
}

export async function simulateStepFunctionsEscalation(idempotencyKey: string): Promise<{
  status: string;
  message: string;
  request: ReliefRequestRecord;
}> {
  const response = await fetch(
    `${API_BASE_URL}/demo/simulate-escalation/${encodeURIComponent(idempotencyKey)}`,
    { method: 'POST' }
  );
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }
  return data;
}

export async function resetDemoBackend(): Promise<DashboardPayload> {
  const response = await fetch(`${API_BASE_URL}/demo/reset`, { method: 'POST' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} resetting demo store`);
  }
  return (await response.json()) as DashboardPayload;
}
