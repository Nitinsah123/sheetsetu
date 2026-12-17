import { randomUUID } from 'crypto';
import cors from 'cors';
import express, { Request, Response } from 'express';
import {
  calculatePriorityScore,
  computeDashboardKpis,
  computeSha256Key,
  computeTtlEpoch,
  resolveNearestHub,
  sortRequestsByPriority,
  validateAndNormalizePayload,
} from '../lib/scoring';
import { buildSeedDataset } from '../lib/seedData';
import {
  AuditEventSource,
  AuditLogEntry,
  ReliefRequestPayload,
  ReliefRequestRecord,
} from '../lib/types';

const app = express();
app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT ?? 4000);
const MAX_AUDIT_LOGS = 200;

interface LocalStoreState {
  requests: Map<string, ReliefRequestRecord>;
  auditLogs: AuditLogEntry[];
  duplicateRequestsBlocked: number;
  doubleDispatchesPrevented: number;
  dlqMessages: number;
}

function createInitialStore(): LocalStoreState {
  const { requests, auditLogs } = buildSeedDataset();
  const requestMap = new Map<string, ReliefRequestRecord>();
  for (const item of requests) {
    requestMap.set(item.idempotencyKey, item);
  }
  return {
    requests: requestMap,
    auditLogs,
    duplicateRequestsBlocked: 0,
    doubleDispatchesPrevented: 0,
    dlqMessages: 0,
  };
}

let store: LocalStoreState = createInitialStore();

function pushAudit(params: {
  source: AuditEventSource;
  action: string;
  httpStatus?: number;
  idempotencyKey?: string;
  hubId?: string;
  message: string;
}): AuditLogEntry {
  const entry: AuditLogEntry = {
    eventId: `${Date.now()}-${randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    source: params.source,
    action: params.action,
    httpStatus: params.httpStatus,
    idempotencyKey: params.idempotencyKey,
    hubId: params.hubId,
    message: params.message,
  };
  store.auditLogs.unshift(entry);
  if (store.auditLogs.length > MAX_AUDIT_LOGS) {
    store.auditLogs = store.auditLogs.slice(0, MAX_AUDIT_LOGS);
  }
  return entry;
}

function scheduleLocalSqsConsumer(
  idempotencyKey: string,
  payload: ReliefRequestPayload,
  sqsMessageId: string,
  attempt = 1
): void {
  setTimeout(() => {
    const record = store.requests.get(idempotencyKey);
    if (!record) return;

    if (payload.simulateDlq) {
      record.retryCount = attempt;
      record.updatedAt = new Date().toISOString();

      if (attempt < 3) {
        pushAudit({
          source: 'SQS',
          action: 'SQS_RETRY_ATTEMPT',
          httpStatus: 500,
          idempotencyKey,
          message: `SQS consumer failed processing poison payload (${payload.district}); retry ${attempt}/3 scheduled.`,
        });
        scheduleLocalSqsConsumer(idempotencyKey, payload, sqsMessageId, attempt + 1);
      } else {
        record.status = 'DLQ_FAILED';
        store.dlqMessages += 1;
        pushAudit({
          source: 'DLQ',
          action: 'MOVED_TO_DLQ',
          httpStatus: 500,
          idempotencyKey,
          message: `maxReceiveCount (3) exceeded for ${payload.district}; message routed to SheetSetuDLQ for manual inspection.`,
        });
      }
      return;
    }

    if (record.status === 'QUEUED_SQS') {
      const { priorityScore, scoreBreakdown } = calculatePriorityScore(
        payload.category,
        payload.urgency,
        payload.strandedCount,
        payload.tempC
      );
      const assignedHubId = resolveNearestHub(payload.state);
      const execArn = `arn:aws:states:ap-south-1:local-mirror:execution:SheetSetuDispatchWorkflow:${idempotencyKey.slice(0, 16)}`;

      record.status = 'OPEN';
      record.priorityScore = priorityScore;
      record.scoreBreakdown = scoreBreakdown;
      record.assignedHubId = assignedHubId;
      record.sqsMessageId = sqsMessageId;
      record.executionArn = execArn;
      record.updatedAt = new Date().toISOString();

      pushAudit({
        source: 'SQS',
        action: 'QUEUE_PROCESSED_OPEN',
        httpStatus: 200,
        idempotencyKey,
        hubId: assignedHubId,
        message: `SQS consumer scored ${payload.district} (${priorityScore} pts) -> OPEN; Step Functions ValidateAndScore -> AssignNearestHub (${assignedHubId}) -> WaitForAck (10m).`,
      });
    }
  }, 260);
}

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'sheetsetu-local-mirror',
    awsMirrorMode: true,
    port: PORT,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

app.get('/requests', (_req: Request, res: Response) => {
  const requests = sortRequestsByPriority(Array.from(store.requests.values()));
  const kpis = computeDashboardKpis(requests, store.auditLogs, {
    duplicateRequestsBlocked: store.duplicateRequestsBlocked,
    doubleDispatchesPrevented: store.doubleDispatchesPrevented,
    dlqMessages: store.dlqMessages,
  });

  res.json({
    requests,
    auditLogs: store.auditLogs,
    kpis,
    timestamp: new Date().toISOString(),
  });
});

app.get('/audit', (_req: Request, res: Response) => {
  res.json({
    auditLogs: store.auditLogs,
    count: store.auditLogs.length,
    timestamp: new Date().toISOString(),
  });
});

app.post('/requests', (req: Request, res: Response) => {
  const validation = validateAndNormalizePayload(req.body);
  if (!validation.valid) {
    pushAudit({
      source: 'API_GW',
      action: 'VALIDATION_FAILED',
      httpStatus: 400,
      message: validation.error,
    });
    res.status(400).json({ error: validation.error });
    return;
  }

  const payload = validation.payload;
  const headerKey = req.header('x-idempotency-key');
  const idempotencyKey = payload.idempotencyKey ?? headerKey?.trim() ?? computeSha256Key(payload);

  // Mirror DynamoDB ConditionExpression: attribute_not_exists(idempotencyKey)
  const existing = store.requests.get(idempotencyKey);
  if (existing) {
    store.duplicateRequestsBlocked += 1;
    pushAudit({
      source: 'DYNAMODB',
      action: 'DUPLICATE_IGNORED',
      httpStatus: 200,
      idempotencyKey,
      message: `200 OK — DUPLICATE_IGNORED: ConditionalCheckFailedException on attribute_not_exists(idempotencyKey) for ${existing.district}.`,
    });

    res.status(200).json({
      status: 'DUPLICATE_IGNORED',
      duplicate: true,
      idempotencyKey,
      message:
        'Idempotent replay detected (attribute_not_exists check failed); duplicate dispatch suppressed.',
      request: existing,
    });
    return;
  }

  const now = new Date().toISOString();
  const { priorityScore, scoreBreakdown } = calculatePriorityScore(
    payload.category,
    payload.urgency,
    payload.strandedCount,
    payload.tempC
  );
  const sqsMessageId = `sqs-${randomUUID().slice(0, 12)}`;

  const record: ReliefRequestRecord = {
    idempotencyKey,
    requestId: `REQ-${idempotencyKey.slice(0, 8).toUpperCase()}`,
    state: payload.state,
    district: payload.district,
    village: payload.village,
    category: payload.category,
    urgency: payload.urgency,
    strandedCount: payload.strandedCount,
    tempC: payload.tempC,
    coordinates: payload.coordinates,
    notes: payload.notes ?? '',
    status: 'QUEUED_SQS',
    priorityScore,
    scoreBreakdown,
    assignedHubId: resolveNearestHub(payload.state),
    sqsMessageId,
    retryCount: 0,
    createdAt: payload.clientCreatedAt ?? now,
    updatedAt: now,
    ttl: computeTtlEpoch(30),
  };

  store.requests.set(idempotencyKey, record);

  pushAudit({
    source: 'DYNAMODB',
    action: 'IDEMPOTENCY_LOCK_ACQUIRED',
    httpStatus: 202,
    idempotencyKey,
    message: `202 Accepted — SHA-256 lock acquired for ${payload.district}, ${payload.state} (score ${priorityScore}).`,
  });
  pushAudit({
    source: 'SQS',
    action: 'ENQUEUED_TO_SYNC_QUEUE',
    httpStatus: 202,
    idempotencyKey,
    message: `Buffered request to SheetSetuSyncQueue (${sqsMessageId}).`,
  });

  scheduleLocalSqsConsumer(idempotencyKey, payload, sqsMessageId);

  res.status(202).json({
    status: 'QUEUED_SQS',
    duplicate: false,
    idempotencyKey,
    sqsMessageId,
    request: record,
  });
});

app.post('/requests/:id/claim', (req: Request, res: Response) => {
  const idempotencyKey = req.params.id?.trim();
  if (!idempotencyKey) {
    res.status(400).json({ error: 'Request ID (idempotencyKey) is required.' });
    return;
  }

  const hubId =
    typeof req.body?.hubId === 'string' && req.body.hubId.trim().length > 0
      ? req.body.hubId.trim()
      : 'Hub-Alpha';

  const record = store.requests.get(idempotencyKey);
  if (!record) {
    res.status(404).json({ error: `Request ${idempotencyKey} not found.` });
    return;
  }

  // Atomic synchronous check-and-set mirroring DynamoDB ConditionExpression: "#s = :open"
  if (record.status !== 'OPEN') {
    store.doubleDispatchesPrevented += 1;
    pushAudit({
      source: 'DYNAMODB',
      action: 'DOUBLE_DISPATCH_PREVENTED',
      httpStatus: 409,
      idempotencyKey,
      hubId,
      message: `409 Conflict — Double Dispatch Prevented: ${hubId} rejected by ConditionExpression (#s = :open); already ${record.status}${record.hubId ? ` by ${record.hubId}` : ''}.`,
    });

    res.status(409).json({
      status: 'CONFLICT',
      code: 'DOUBLE_DISPATCH_PREVENTED',
      idempotencyKey,
      hubId,
      winningHubId: record.hubId,
      currentStatus: record.status,
      message: `409 Conflict — Double Dispatch Prevented (winner: ${record.hubId ?? record.status})`,
      request: record,
    });
    return;
  }

  const now = new Date().toISOString();
  record.status = 'CLAIMED';
  record.hubId = hubId;
  record.claimedAt = now;
  record.updatedAt = now;

  pushAudit({
    source: 'DYNAMODB',
    action: 'ATOMIC_CLAIM_WON',
    httpStatus: 200,
    idempotencyKey,
    hubId,
    message: `200 OK — CLAIMED atomically by ${hubId} on ${record.district} (ConditionExpression #s = :open succeeded).`,
  });

  res.status(200).json({
    status: 'CLAIMED',
    idempotencyKey,
    hubId,
    message: `200 OK — CLAIMED atomically by ${hubId}`,
    request: record,
  });
});

app.post('/demo/simulate-escalation/:id', (req: Request, res: Response) => {
  const idempotencyKey = req.params.id?.trim();
  const record = idempotencyKey ? store.requests.get(idempotencyKey) : undefined;
  if (!record) {
    res.status(404).json({ error: 'Request not found.' });
    return;
  }
  if (record.status === 'CLAIMED') {
    res.status(409).json({
      error: `Request already CLAIMED by ${record.hubId}; Step Functions CheckAckStatus chose Complete.`,
    });
    return;
  }

  const now = new Date().toISOString();
  record.status = 'ESCALATED';
  record.escalatedAt = now;
  record.updatedAt = now;

  pushAudit({
    source: 'STEP_FUNCTIONS',
    action: 'ACK_TIMEOUT_10M_ELAPSED',
    httpStatus: 200,
    idempotencyKey: record.idempotencyKey,
    message: `WaitForAck (10m) elapsed on ${record.district}; CheckAckStatus evaluated UNCLAIMED -> EscalateViaSNS.`,
  });
  pushAudit({
    source: 'SNS',
    action: 'ESCALATED_VIA_SNS',
    httpStatus: 200,
    idempotencyKey: record.idempotencyKey,
    hubId: record.assignedHubId,
    message: `SNS Topic SheetSetuEscalations published critical alert for ${record.district}, ${record.state} (Score ${record.priorityScore}).`,
  });

  res.json({
    status: 'ESCALATED',
    request: record,
    message: `Escalated ${record.district} via SheetSetuEscalations SNS topic.`,
  });
});

app.post('/demo/reset', (_req: Request, res: Response) => {
  store = createInitialStore();
  pushAudit({
    source: 'LOCAL_MIRROR',
    action: 'DEMO_STORE_RESET',
    httpStatus: 200,
    message: 'Demo store reset to 5 pan-India winter cut-off seed requests.',
  });
  const requests = sortRequestsByPriority(Array.from(store.requests.values()));
  res.json({
    ok: true,
    requests,
    auditLogs: store.auditLogs,
    kpis: computeDashboardKpis(requests, store.auditLogs, {
      duplicateRequestsBlocked: 0,
      doubleDispatchesPrevented: 0,
      dlqMessages: 0,
    }),
  });
});

app.listen(PORT, () => {
  console.log(`SheetSetu Local Mirror listening on http://localhost:${PORT}`);
});
