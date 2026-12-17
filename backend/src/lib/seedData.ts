import { calculatePriorityScore, computeSha256Key, computeTtlEpoch, resolveNearestHub } from './scoring';
import { AuditLogEntry, ReliefRequestPayload, ReliefRequestRecord } from './types';

interface SeedSpec {
  payload: ReliefRequestPayload;
  minutesAgo: number;
}

const WINTER_SEEDS: SeedSpec[] = [
  {
    minutesAgo: 42,
    payload: {
      state: 'Ladakh',
      district: 'Leh (Khardung La Sector)',
      category: 'Fuel',
      urgency: 'Critical',
      strandedCount: 22,
      tempC: -16,
      coordinates: '34.1526, 77.5771',
      notes:
        'Whiteout closed Khardung La & Tanglang La passes; community shelter diesel generator critically low.',
      clientCreatedAt: '2026-12-17T07:50:00.000Z',
    },
  },
  {
    minutesAgo: 35,
    payload: {
      state: 'Uttarakhand',
      district: 'Munsiyari, Pithoragarh',
      category: 'Medical',
      urgency: 'Critical',
      strandedCount: 14,
      tempC: -8,
      coordinates: '30.0681, 80.2370',
      notes:
        'Thal-Munsiyari road blocked by 4ft snow drift; 2 elderly pilgrims need oxygen cylinders and trauma meds.',
      clientCreatedAt: '2026-12-17T07:57:00.000Z',
    },
  },
  {
    minutesAgo: 26,
    payload: {
      state: 'Uttarakhand',
      district: 'Joshimath, Chamoli',
      category: 'Blankets',
      urgency: 'High',
      strandedCount: 35,
      tempC: -3,
      coordinates: '30.5506, 79.5660',
      notes:
        'Landslide & freezing sleet cut off upper relief camp near Auli approach; 35 evacuees need thermal blankets.',
      clientCreatedAt: '2026-12-17T08:06:00.000Z',
    },
  },
  {
    minutesAgo: 18,
    payload: {
      state: 'Arunachal Pradesh',
      district: 'Tawang (Sela Pass Ridge)',
      category: 'Medical',
      urgency: 'High',
      strandedCount: 9,
      tempC: -5,
      coordinates: '27.5860, 91.8594',
      notes:
        'Dense fog & black ice isolated border hamlet; urgent insulin cold-chain and frostbite kits required.',
      clientCreatedAt: '2026-12-17T08:14:00.000Z',
    },
  },
  {
    minutesAgo: 11,
    payload: {
      state: 'Himachal Pradesh',
      district: 'Manali, Kullu',
      category: 'Ration',
      urgency: 'Medium',
      strandedCount: 18,
      tempC: -2,
      coordinates: '32.2432, 77.1892',
      notes:
        'Solang-Atal Tunnel approach buried under avalanche debris; stranded bus passengers require dry rations & baby food.',
      clientCreatedAt: '2026-12-17T08:21:00.000Z',
    },
  },
];

export function buildSeedDataset(): {
  requests: ReliefRequestRecord[];
  auditLogs: AuditLogEntry[];
} {
  const now = Date.now();
  const requests: ReliefRequestRecord[] = [];
  const auditLogs: AuditLogEntry[] = [];

  for (const spec of WINTER_SEEDS) {
    const idempotencyKey = computeSha256Key(spec.payload);
    const { priorityScore, scoreBreakdown } = calculatePriorityScore(
      spec.payload.category,
      spec.payload.urgency,
      spec.payload.strandedCount,
      spec.payload.tempC
    );
    const createdAt = new Date(now - spec.minutesAgo * 60 * 1000).toISOString();
    const assignedHubId = resolveNearestHub(spec.payload.state);
    const record: ReliefRequestRecord = {
      idempotencyKey,
      requestId: `REQ-${idempotencyKey.slice(0, 8).toUpperCase()}`,
      state: spec.payload.state,
      district: spec.payload.district,
      village: spec.payload.village,
      category: spec.payload.category,
      urgency: spec.payload.urgency,
      strandedCount: spec.payload.strandedCount,
      tempC: spec.payload.tempC,
      coordinates: spec.payload.coordinates,
      notes: spec.payload.notes ?? '',
      status: 'OPEN',
      priorityScore,
      scoreBreakdown,
      assignedHubId,
      retryCount: 0,
      executionArn: `arn:aws:states:ap-south-1:000000000000:execution:SheetSetuDispatchWorkflow:${idempotencyKey.slice(0, 16)}`,
      createdAt,
      updatedAt: createdAt,
      ttl: computeTtlEpoch(30),
    };

    requests.push(record);
    auditLogs.push({
      eventId: `seed-${idempotencyKey.slice(0, 10)}`,
      timestamp: createdAt,
      source: 'STEP_FUNCTIONS',
      action: 'DISPATCH_WORKFLOW_STARTED',
      httpStatus: 200,
      idempotencyKey,
      hubId: assignedHubId,
      message: `Seeded ${spec.payload.district} (${spec.payload.state}) — score ${priorityScore}, assigned ${assignedHubId}, awaiting Ack (10m timer).`,
    });
  }

  return {
    requests,
    auditLogs: auditLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
  };
}
