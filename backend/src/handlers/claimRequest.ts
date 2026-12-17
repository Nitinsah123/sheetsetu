import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { recordAuditEvent } from '../lib/auditStore';
import { ddbDocClient, jsonResponse } from '../lib/awsClients';
import { ReliefRequestRecord } from '../lib/types';

export const handler = async (
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyResultV2> => {
  const tableName = process.env.TABLE_NAME;
  if (!tableName) {
    return jsonResponse(500, { error: 'Server misconfiguration: TABLE_NAME missing.' });
  }

  const idempotencyKey = event.pathParameters?.id?.trim();
  if (!idempotencyKey) {
    return jsonResponse(400, { error: 'Path parameter {id} (idempotencyKey) is required.' });
  }

  let hubId = 'Hub-Alpha';
  try {
    if (event.body) {
      const parsed = JSON.parse(event.body) as { hubId?: string };
      if (typeof parsed.hubId === 'string' && parsed.hubId.trim().length > 0) {
        hubId = parsed.hubId.trim();
      }
    }
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON payload.' });
  }

  const now = new Date().toISOString();

  try {
    const result = await ddbDocClient.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { idempotencyKey },
        UpdateExpression:
          'SET #s = :claimed, hubId = :hubId, claimedAt = :now, updatedAt = :now',
        ConditionExpression: '#s = :open',
        ExpressionAttributeNames: {
          '#s': 'status',
        },
        ExpressionAttributeValues: {
          ':claimed': 'CLAIMED',
          ':open': 'OPEN',
          ':hubId': hubId,
          ':now': now,
        },
        ReturnValues: 'ALL_NEW',
      })
    );

    const updated = result.Attributes as ReliefRequestRecord;

    await recordAuditEvent({
      source: 'DYNAMODB',
      action: 'ATOMIC_CLAIM_WON',
      httpStatus: 200,
      idempotencyKey,
      hubId,
      message: `${hubId} won DynamoDB conditional lock (#s = :open) and claimed ${updated.district}.`,
    });

    return jsonResponse(200, {
      status: 'CLAIMED',
      idempotencyKey,
      hubId,
      message: `200 OK — CLAIMED atomically by ${hubId}`,
      request: updated,
    });
  } catch (error) {
    if (
      error instanceof ConditionalCheckFailedException ||
      (error as { name?: string })?.name === 'ConditionalCheckFailedException'
    ) {
      const existingResult = await ddbDocClient.send(
        new GetCommand({
          TableName: tableName,
          Key: { idempotencyKey },
        })
      );
      const current = existingResult.Item as ReliefRequestRecord | undefined;

      if (!current) {
        return jsonResponse(404, { error: `Request ${idempotencyKey} not found.` });
      }

      await recordAuditEvent({
        source: 'DYNAMODB',
        action: 'DOUBLE_DISPATCH_PREVENTED',
        httpStatus: 409,
        idempotencyKey,
        hubId,
        message: `409 Conflict — ${hubId} blocked by ConditionExpression (#s = :open); already ${current.status}${current.hubId ? ` by ${current.hubId}` : ''}.`,
      });

      return jsonResponse(409, {
        status: 'CONFLICT',
        code: 'DOUBLE_DISPATCH_PREVENTED',
        idempotencyKey,
        hubId,
        winningHubId: current.hubId,
        currentStatus: current.status,
        message: `409 Conflict — Double Dispatch Prevented (already ${current.status}${current.hubId ? ` by ${current.hubId}` : ''})`,
        request: current,
      });
    }

    console.error('Claim update error:', error);
    return jsonResponse(500, { error: 'Failed to claim relief request.' });
  }
};
