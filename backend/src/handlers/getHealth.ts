import { APIGatewayProxyResultV2 } from 'aws-lambda';
import { jsonResponse } from '../lib/awsClients';

export const handler = async (): Promise<APIGatewayProxyResultV2> => {
  return jsonResponse(200, {
    status: 'ok',
    service: 'sheetsetu-aws-serverless',
    runtime: 'nodejs20.x',
    timestamp: new Date().toISOString(),
  });
};
