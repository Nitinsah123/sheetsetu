import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { recordAuditEvent } from '../lib/auditStore';
import { ddbDocClient } from '../lib/awsClients';
import { calculatePriorityScore, resolveNearestHub } from '../lib/scoring';
import { ReliefCategory, UrgencyLevel } from '../lib/types';

interface WorkflowInput {
  action: 'VALIDATE_AND_SCORE' | 'ASSIGN_NEAREST_HUB' | 'MARK_ESCALATED';
  input: {
    idempotencyKey: string;
    state: string;
    district: string;
    category: ReliefCategory;
    urgency: UrgencyLevel;
    strandedCount: number;
    tempC: number;
    priorityScore?: number;
    assignedHubId?: string;
  };
}

export const handler = async (event: WorkflowInput): Promise<Record<string, unknown>> => {
  const { action, input } = event;
  const tableName = process.env.TABLE_NAME;

  if (action === 'VALIDATE_AND_SCORE') {
    const { priorityScore, scoreBreakdown } = calculatePriorityScore(
      input.category,
      input.urgency,
      input.strandedCount,
      input.tempC
    );
    await recordAuditEvent({
      source: 'STEP_FUNCTIONS',
      action: 'SFN_VALIDATE_AND_SCORE',
      idempotencyKey: input.idempotencyKey,
      message: `Step Functions ValidateAndScore verified ${input.district} with priority score ${priorityScore}.`,
    });
    return {
      validated: true,
      priorityScore,
      scoreBreakdown,
    };
  }

  if (action === 'ASSIGN_NEAREST_HUB') {
    const assignedHubId = input.assignedHubId ?? resolveNearestHub(input.state);
    if (tableName) {
      await ddbDocClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { idempotencyKey: input.idempotencyKey },
          UpdateExpression: 'SET assignedHubId = :hub, updatedAt = :now',
          ExpressionAttributeValues: {
            ':hub': assignedHubId,
            ':now': new Date().toISOString(),
          },
        })
      );
    }

    await recordAuditEvent({
      source: 'STEP_FUNCTIONS',
      action: 'SFN_ASSIGN_NEAREST_HUB',
      idempotencyKey: input.idempotencyKey,
      hubId: assignedHubId,
      message: `Step Functions AssignNearestHub routed ${input.district} to ${assignedHubId}; entering 10m WaitForAck.`,
    });

    return {
      assignedHubId,
      waitSeconds: 600,
    };
  }

  if (action === 'MARK_ESCALATED' && tableName) {
    const now = new Date().toISOString();
    try {
      await ddbDocClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { idempotencyKey: input.idempotencyKey },
          UpdateExpression: 'SET #s = :escalated, escalatedAt = :now, updatedAt = :now',
          ConditionExpression: '#s = :open',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: {
            ':escalated': 'ESCALATED',
            ':open': 'OPEN',
            ':now': now,
          },
        })
      );
    } catch (err) {
      if ((err as { name?: string })?.name !== 'ConditionalCheckFailedException') {
        throw err;
      }
    }

    await recordAuditEvent({
      source: 'SNS',
      action: 'ESCALATED_VIA_SNS',
      idempotencyKey: input.idempotencyKey,
      message: `10m Ack timer expired without claim; escalated ${input.district} alert via SheetSetuEscalations SNS topic.`,
    });
  }

  return { ok: true };
};
