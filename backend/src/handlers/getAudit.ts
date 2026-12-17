import { APIGatewayProxyResultV2 } from 'aws-lambda';
import { fetchAuditLogs } from '../lib/auditStore';
import { jsonResponse } from '../lib/awsClients';

export const handler = async (): Promise<APIGatewayProxyResultV2> => {
  try {
    const auditLogs = await fetchAuditLogs(150);
    return jsonResponse(200, {
      auditLogs,
      count: auditLogs.length,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('getAudit error:', error);
    return jsonResponse(500, { error: 'Failed to retrieve audit telemetry.' });
  }
};
