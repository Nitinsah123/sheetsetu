import { PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { APIGatewayProxyResultV2 } from 'aws-lambda';
import { fetchAuditLogs, recordAuditEvent } from '../lib/auditStore';
import { ddbDocClient, jsonResponse } from '../lib/awsClients';
import { computeDashboardKpis, sortRequestsByPriority } from '../lib/scoring';
import { buildSeedDataset } from '../lib/seedData';
import { ReliefRequestRecord } from '../lib/types';

async function ensureSeedDataIfEmpty(tableName: string): Promise<ReliefRequestRecord[]> {
  const scanResult = await ddbDocClient.send(
    new ScanCommand({
      TableName: tableName,
    })
  );
  const existing = (scanResult.Items ?? []) as ReliefRequestRecord[];
  if (existing.length > 0) {
    return existing;
  }

  const { requests } = buildSeedDataset();
  for (const seed of requests) {
    try {
      await ddbDocClient.send(
        new PutCommand({
          TableName: tableName,
          Item: seed,
          ConditionExpression: 'attribute_not_exists(idempotencyKey)',
        })
      );
    } catch (err) {
      if ((err as { name?: string })?.name !== 'ConditionalCheckFailedException') {
        console.warn('Seed insert error:', err);
      }
    }
  }

  await recordAuditEvent({
    source: 'LAMBDA',
    action: 'DEMO_SEEDS_INITIALIZED',
    httpStatus: 200,
    message:
      'Initialized 5 pan-India winter cut-off demo requests (Leh, Munsiyari, Joshimath, Tawang, Manali).',
  });

  return requests;
}

export const handler = async (): Promise<APIGatewayProxyResultV2> => {
  const tableName = process.env.TABLE_NAME;
  if (!tableName) {
    return jsonResponse(500, { error: 'Server misconfiguration: TABLE_NAME missing.' });
  }

  try {
    const items = await ensureSeedDataIfEmpty(tableName);
    const requests = sortRequestsByPriority(items);
    const auditLogs = await fetchAuditLogs(100);
    const kpis = computeDashboardKpis(requests, auditLogs);

    return jsonResponse(200, {
      requests,
      auditLogs,
      kpis,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('getRequests error:', error);
    return jsonResponse(500, { error: 'Failed to retrieve relief requests.' });
  }
};
