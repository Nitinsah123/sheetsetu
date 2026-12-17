export type ReliefCategory = 'Medical' | 'Blankets' | 'Ration' | 'Fuel';
export type UrgencyLevel = 'Critical' | 'High' | 'Medium';

export type RequestStatus =
  | 'QUEUED_OFFLINE'
  | 'SYNCING'
  | 'QUEUED_SQS'
  | 'OPEN'
  | 'CLAIMED'
  | 'DUPLICATE_IGNORED'
  | 'ESCALATED'
  | 'DLQ_FAILED';

export interface ScoreBreakdown {
  medicalBonus: number;
  urgencyPoints: number;
  strandedPoints: number;
  coldPoints: number;
}

export interface ReliefRequestPayload {
  idempotencyKey?: string;
  state: string;
  district: string;
  village?: string;
  category: ReliefCategory;
  urgency: UrgencyLevel;
  strandedCount: number;
  tempC: number;
  coordinates?: string;
  notes?: string;
  clientCreatedAt?: string;
  simulateDlq?: boolean;
}

export interface ReliefRequestRecord {
  idempotencyKey: string;
  requestId: string;
  state: string;
  district: string;
  village?: string;
  category: ReliefCategory;
  urgency: UrgencyLevel;
  strandedCount: number;
  tempC: number;
  coordinates?: string;
  notes: string;
  status: RequestStatus;
  priorityScore: number;
  scoreBreakdown: ScoreBreakdown;
  assignedHubId: string;
  hubId?: string;
  executionArn?: string;
  sqsMessageId?: string;
  retryCount: number;
  escalatedAt?: string;
  claimedAt?: string;
  createdAt: string;
  updatedAt: string;
  ttl: number;
}

export type AuditEventSource =
  | 'PWA'
  | 'API_GW'
  | 'LAMBDA'
  | 'DYNAMODB'
  | 'SQS'
  | 'DLQ'
  | 'STEP_FUNCTIONS'
  | 'SNS'
  | 'LOCAL_MIRROR';

export interface AuditLogEntry {
  eventId: string;
  timestamp: string;
  source: AuditEventSource;
  action: string;
  httpStatus?: number;
  idempotencyKey?: string;
  hubId?: string;
  message: string;
  metadata?: Record<string, unknown>;
}

export interface DashboardKPIs {
  pendingRequests: number;
  criticalAlerts: number;
  duplicateRequestsBlocked: number;
  doubleDispatchesPrevented: number;
  claimedRequests: number;
  escalatedRequests: number;
  dlqMessages: number;
  totalRequests: number;
}
