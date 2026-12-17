import { createHash } from 'crypto';
import {
  AuditLogEntry,
  DashboardKPIs,
  ReliefCategory,
  ReliefRequestPayload,
  ReliefRequestRecord,
  ScoreBreakdown,
  UrgencyLevel,
} from './types';

const VALID_CATEGORIES = new Set<ReliefCategory>(['Medical', 'Blankets', 'Ration', 'Fuel']);
const VALID_URGENCIES = new Set<UrgencyLevel>(['Critical', 'High', 'Medium']);

const REGIONAL_HUB_MAP: Record<string, string> = {
  uttarakhand: 'Hub-Haldwani-UK',
  'himachal pradesh': 'Hub-Kullu-HP',
  ladakh: 'Hub-Leh-LA',
  'arunachal pradesh': 'Hub-Tezpur-AR',
  'jammu and kashmir': 'Hub-Srinagar-JK',
  sikkim: 'Hub-Gangtok-SK',
  assam: 'Hub-Guwahati-AS',
  punjab: 'Hub-Chandigarh-PB',
  bihar: 'Hub-Patna-BR',
  odisha: 'Hub-Bhubaneswar-OD',
  kerala: 'Hub-Kochi-KL',
  maharashtra: 'Hub-Pune-MH',
};

/**
 * Exact SheetSetu priority scoring algorithm:
 * score = (category === 'Medical' ? 40 : 0)
 *       + urgencyWeight(Critical=3, High=2, Medium=1) * 25
 *       + strandedCount * 2
 *       + Math.max(0, (10 - tempC) * 4)
 */
export function calculatePriorityScore(
  category: ReliefCategory,
  urgency: UrgencyLevel,
  strandedCount: number,
  tempC: number
): { priorityScore: number; scoreBreakdown: ScoreBreakdown } {
  const medicalBonus = category === 'Medical' ? 40 : 0;
  const urgencyWeight = urgency === 'Critical' ? 3 : urgency === 'High' ? 2 : 1;
  const urgencyPoints = urgencyWeight * 25;
  const strandedPoints = Math.max(0, strandedCount) * 2;
  const coldPoints = Math.max(0, (10 - tempC) * 4);
  const priorityScore = Number(
    (medicalBonus + urgencyPoints + strandedPoints + coldPoints).toFixed(2)
  );

  return {
    priorityScore,
    scoreBreakdown: {
      medicalBonus,
      urgencyPoints,
      strandedPoints,
      coldPoints,
    },
  };
}

export function resolveNearestHub(state: string): string {
  const normalized = state.trim().toLowerCase();
  return REGIONAL_HUB_MAP[normalized] ?? 'Hub-NDMA-Central';
}

export function computeSha256Key(payload: ReliefRequestPayload): string {
  const canonical = JSON.stringify({
    state: payload.state.trim(),
    district: payload.district.trim(),
    village: (payload.village ?? '').trim(),
    category: payload.category,
    urgency: payload.urgency,
    strandedCount: payload.strandedCount,
    tempC: payload.tempC,
    coordinates: (payload.coordinates ?? '').trim(),
    notes: (payload.notes ?? '').trim(),
    clientCreatedAt: payload.clientCreatedAt ?? '',
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function computeTtlEpoch(days = 30): number {
  return Math.floor(Date.now() / 1000) + days * 24 * 60 * 60;
}

export function validateAndNormalizePayload(
  raw: unknown
): { valid: true; payload: ReliefRequestPayload } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }

  const input = raw as Record<string, unknown>;
  const state = typeof input.state === 'string' ? input.state.trim() : '';
  const district = typeof input.district === 'string' ? input.district.trim() : '';
  const village = typeof input.village === 'string' ? input.village.trim() : undefined;
  const category = input.category as ReliefCategory;
  const urgency = input.urgency as UrgencyLevel;
  const strandedCount = Number(input.strandedCount);
  const tempC = Number(input.tempC);
  const coordinates = typeof input.coordinates === 'string' ? input.coordinates.trim() : undefined;
  const notes = typeof input.notes === 'string' ? input.notes.trim() : '';
  const idempotencyKey =
    typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim().length > 0
      ? input.idempotencyKey.trim()
      : undefined;
  const clientCreatedAt =
    typeof input.clientCreatedAt === 'string' && input.clientCreatedAt.trim().length > 0
      ? input.clientCreatedAt.trim()
      : undefined;
  const simulateDlq = Boolean(input.simulateDlq);

  if (!state) {
    return { valid: false, error: 'Field "state" is required.' };
  }
  if (!district) {
    return { valid: false, error: 'Field "district" is required.' };
  }
  if (!VALID_CATEGORIES.has(category)) {
    return { valid: false, error: 'Field "category" must be Medical, Blankets, Ration, or Fuel.' };
  }
  if (!VALID_URGENCIES.has(urgency)) {
    return { valid: false, error: 'Field "urgency" must be Critical, High, or Medium.' };
  }
  if (!Number.isFinite(strandedCount) || strandedCount < 1 || strandedCount > 100000) {
    return { valid: false, error: 'Field "strandedCount" must be a positive number between 1 and 100000.' };
  }
  if (!Number.isFinite(tempC) || tempC < -60 || tempC > 60) {
    return { valid: false, error: 'Field "tempC" must be a realistic temperature between -60 and 60°C.' };
  }

  return {
    valid: true,
    payload: {
      idempotencyKey,
      state,
      district,
      village,
      category,
      urgency,
      strandedCount: Math.round(strandedCount),
      tempC,
      coordinates,
      notes,
      clientCreatedAt,
      simulateDlq,
    },
  };
}

export function sortRequestsByPriority(records: ReliefRequestRecord[]): ReliefRequestRecord[] {
  return [...records].sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) {
      return b.priorityScore - a.priorityScore;
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function computeDashboardKpis(
  requests: ReliefRequestRecord[],
  auditLogs: AuditLogEntry[],
  counters?: {
    duplicateRequestsBlocked?: number;
    doubleDispatchesPrevented?: number;
    dlqMessages?: number;
  }
): DashboardKPIs {
  const pendingRequests = requests.filter(
    (r) => r.status === 'OPEN' || r.status === 'QUEUED_SQS' || r.status === 'ESCALATED'
  ).length;
  const criticalAlerts = requests.filter(
    (r) => r.urgency === 'Critical' && r.status !== 'CLAIMED'
  ).length;
  const claimedRequests = requests.filter((r) => r.status === 'CLAIMED').length;
  const escalatedRequests = requests.filter((r) => r.status === 'ESCALATED').length;

  const duplicateFromAudit = auditLogs.filter((l) => l.action === 'DUPLICATE_IGNORED').length;
  const conflictsFromAudit = auditLogs.filter(
    (l) => l.action === 'DOUBLE_DISPATCH_PREVENTED'
  ).length;
  const dlqFromAudit = auditLogs.filter((l) => l.action === 'MOVED_TO_DLQ').length;

  return {
    pendingRequests,
    criticalAlerts,
    duplicateRequestsBlocked: counters?.duplicateRequestsBlocked ?? duplicateFromAudit,
    doubleDispatchesPrevented: counters?.doubleDispatchesPrevented ?? conflictsFromAudit,
    claimedRequests,
    escalatedRequests,
    dlqMessages: counters?.dlqMessages ?? dlqFromAudit,
    totalRequests: requests.length,
  };
}
