import { randomUUID } from 'crypto';
import { PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { ddbDocClient } from './awsClients';
import { computeTtlEpoch } from './scoring';
import { AuditEventSource, AuditLogEntry } from './types';

export async function recordAuditEvent(params: {
  source: AuditEventSource;
  action: string;
  httpStatus?: number;
  idempotencyKey?: string;
  hubId?: string;
  message: string;
  metadata?: Record<string, unknown>;
}): Promise<AuditLogEntry> {
  const entry: AuditLogEntry = {
    eventId: `${Date.now()}-${randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    source: params.source,
    action: params.action,
    httpStatus: params.httpStatus,
    idempotencyKey: params.idempotencyKey,
    hubId: params.hubId,
    message: params.message,
    metadata: params.metadata,
  };

  const auditTableName = process.env.AUDIT_TABLE_NAME;
  if (auditTableName) {
    try {
      await ddbDocClient.send(
        new PutCommand({
          TableName: auditTableName,
          Item: {
            ...entry,
            ttl: computeTtlEpoch(30),
          },
        })
      );
    } catch (error) {
      console.warn('Failed to write audit log to DynamoDB:', error);
    }
  }

  return entry;
}

export async function fetchAuditLogs(limit = 100): Promise<AuditLogEntry[]> {
  const auditTableName = process.env.AUDIT_TABLE_NAME;
  if (!auditTableName) {
    return [];
  }

  try {
    const result = await ddbDocClient.send(
      new ScanCommand({
        TableName: auditTableName,
      })
    );
    const items = (result.Items ?? []) as AuditLogEntry[];
    return items
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, limit);
  } catch (error) {
    console.warn('Failed to scan audit logs from DynamoDB:', error);
    return [];
  }
}
