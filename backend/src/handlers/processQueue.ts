import { StartExecutionCommand } from '@aws-sdk/client-sfn';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { SQSBatchItemFailure, SQSBatchResponse, SQSEvent } from 'aws-lambda';
import { recordAuditEvent } from '../lib/auditStore';
import { ddbDocClient, sfnClient } from '../lib/awsClients';
import { calculatePriorityScore, resolveNearestHub } from '../lib/scoring';
import { ReliefRequestPayload } from '../lib/types';

interface SqsEnvelope {
  idempotencyKey: string;
  payload: ReliefRequestPayload;
}

export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {
  const tableName = process.env.TABLE_NAME;
  const stateMachineArn = process.env.STATE_MACHINE_ARN;

  if (!tableName) {
    throw new Error('TABLE_NAME environment variable is required.');
  }

  const batchItemFailures: SQSBatchItemFailure[] = [];

  for (const record of event.Records) {
    try {
      const envelope = JSON.parse(record.body) as SqsEnvelope;
      const { idempotencyKey, payload } = envelope;

      if (!idempotencyKey || !payload) {
        throw new Error('Malformed SQS message body: missing idempotencyKey or payload.');
      }

      if (payload.simulateDlq) {
        throw new Error('Simulated poison payload failure; routing to SheetSetuDLQ after 3 attempts.');
      }

      const { priorityScore, scoreBreakdown } = calculatePriorityScore(
        payload.category,
        payload.urgency,
        payload.strandedCount,
        payload.tempC
      );
      const assignedHubId = resolveNearestHub(payload.state);
      const now = new Date().toISOString();

      let executionArn: string | undefined;
      if (stateMachineArn) {
        const sfnOutput = await sfnClient.send(
          new StartExecutionCommand({
            stateMachineArn,
            name: `req-${idempotencyKey.slice(0, 24)}-${Date.now()}`,
            input: JSON.stringify({
              idempotencyKey,
              state: payload.state,
              district: payload.district,
              category: payload.category,
              urgency: payload.urgency,
              strandedCount: payload.strandedCount,
              tempC: payload.tempC,
              priorityScore,
              assignedHubId,
            }),
          })
        );
        executionArn = sfnOutput.executionArn;
      }

      try {
        await ddbDocClient.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { idempotencyKey },
            UpdateExpression:
              'SET #s = :open, priorityScore = :score, scoreBreakdown = :breakdown, assignedHubId = :hub, sqsMessageId = :msgId, executionArn = :execArn, updatedAt = :now',
            ConditionExpression: 'attribute_exists(idempotencyKey) AND #s = :queued',
            ExpressionAttributeNames: {
              '#s': 'status',
            },
            ExpressionAttributeValues: {
              ':open': 'OPEN',
              ':queued': 'QUEUED_SQS',
              ':score': priorityScore,
              ':breakdown': scoreBreakdown,
              ':hub': assignedHubId,
              ':msgId': record.messageId,
              ':execArn': executionArn ?? 'local-step-fn',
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
        source: 'SQS',
        action: 'QUEUE_PROCESSED_OPEN',
        httpStatus: 200,
        idempotencyKey,
        hubId: assignedHubId,
        message: `SQS consumer scored ${payload.district} (${priorityScore} pts), marked OPEN, and started Step Functions execution.`,
      });
    } catch (error) {
      console.error('SQS record processing failed:', record.messageId, error);
      await recordAuditEvent({
        source: 'DLQ',
        action: 'SQS_RETRY_SCHEDULED',
        httpStatus: 500,
        message: `SQS processing error for message ${record.messageId}: ${error instanceof Error ? error.message : 'Unknown error'}`,
      });
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
};
