import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { recordAuditEvent } from '../lib/auditStore';
import { ddbDocClient, jsonResponse, sqsClient } from '../lib/awsClients';
import {
  calculatePriorityScore,
  computeSha256Key,
  computeTtlEpoch,
  resolveNearestHub,
  validateAndNormalizePayload,
} from '../lib/scoring';
import { ReliefRequestRecord } from '../lib/types';

export const handler = async (
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyResultV2> => {
  const tableName = process.env.TABLE_NAME;
  const queueUrl = process.env.QUEUE_URL;

  if (!tableName || !queueUrl) {
    return jsonResponse(500, {
      error: 'Server misconfiguration: TABLE_NAME and QUEUE_URL must be defined.',
    });
  }

  let rawBody: unknown;
  try {
    rawBody = event.body ? JSON.parse(event.body) : {};
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON payload.' });
  }

  const validation = validateAndNormalizePayload(rawBody);
  if (!validation.valid) {
    await recordAuditEvent({
      source: 'API_GW',
      action: 'VALIDATION_FAILED',
      httpStatus: 400,
      message: validation.error,
    });
    return jsonResponse(400, { error: validation.error });
  }

  const payload = validation.payload;
  const headerKey =
    event.headers?.['x-idempotency-key'] ?? event.headers?.['X-Idempotency-Key'];
  const idempotencyKey =
    payload.idempotencyKey ?? headerKey?.trim() ?? computeSha256Key(payload);

  const now = new Date().toISOString();
  const { priorityScore, scoreBreakdown } = calculatePriorityScore(
    payload.category,
    payload.urgency,
    payload.strandedCount,
    payload.tempC
  );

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
    retryCount: 0,
    createdAt: payload.clientCreatedAt ?? now,
    updatedAt: now,
    ttl: computeTtlEpoch(30),
  };

  try {
    await ddbDocClient.send(
      new PutCommand({
        TableName: tableName,
        Item: record,
        ConditionExpression: 'attribute_not_exists(idempotencyKey)',
      })
    );
  } catch (error) {
    if (
      error instanceof ConditionalCheckFailedException ||
      (error as { name?: string })?.name === 'ConditionalCheckFailedException'
    ) {
      const existing = await ddbDocClient.send(
        new GetCommand({
          TableName: tableName,
          Key: { idempotencyKey },
        })
      );

      await recordAuditEvent({
        source: 'DYNAMODB',
        action: 'DUPLICATE_IGNORED',
        httpStatus: 200,
        idempotencyKey,
        message: `Idempotency lock hit on attribute_not_exists(idempotencyKey) for ${payload.district}; duplicate request suppressed.`,
      });

      return jsonResponse(200, {
        status: 'DUPLICATE_IGNORED',
        duplicate: true,
        idempotencyKey,
        message:
          'Idempotent replay detected by DynamoDB ConditionalCheckFailedException; duplicate dispatch suppressed.',
        request: existing.Item ?? record,
      });
    }

    console.error('DynamoDB PutCommand error:', error);
    return jsonResponse(500, { error: 'Failed to persist idempotency lock in DynamoDB.' });
  }

  await recordAuditEvent({
    source: 'DYNAMODB',
    action: 'IDEMPOTENCY_LOCK_ACQUIRED',
    httpStatus: 202,
    idempotencyKey,
    message: `Acquired SHA-256 idempotency lock for ${payload.district}, ${payload.state} (score ${priorityScore}).`,
  });

  const sqsResult = await sqsClient.send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify({
        idempotencyKey,
        payload,
      }),
      MessageAttributes: {
        urgency: {
          DataType: 'String',
          StringValue: payload.urgency,
        },
        category: {
          DataType: 'String',
          StringValue: payload.category,
        },
      },
    })
  );

  await recordAuditEvent({
    source: 'SQS',
    action: 'ENQUEUED_TO_SYNC_QUEUE',
    httpStatus: 202,
    idempotencyKey,
    message: `Enqueued payload to SheetSetuSyncQueue (MessageId: ${sqsResult.MessageId ?? 'n/a'}).`,
  });

  return jsonResponse(202, {
    status: 'QUEUED_SQS',
    duplicate: false,
    idempotencyKey,
    sqsMessageId: sqsResult.MessageId,
    request: {
      ...record,
      sqsMessageId: sqsResult.MessageId,
    },
  });
};
