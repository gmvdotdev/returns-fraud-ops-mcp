import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod/v4';
import { DomainError, execute, failure, pkg } from './lib/common.mjs';
import bracketing from './tools/bracketing.mjs';
import exchange from './tools/exchange.mjs';
import policy from './tools/policy.mjs';
import anomalies from './tools/anomalies.mjs';
import fees from './tools/fees.mjs';
import wismo from './tools/wismo.mjs';

export const SERVER_NAME = 'gmv-returns-fraud-ops-mcp';
export const SERVER_VERSION = pkg.version;
export const tools = [bracketing, exchange, policy, anomalies, fees, wismo];

const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export function createReturnsFraudOpsServer() {
  // Own the validation boundary so SDK schema failures also have structuredContent.
  const server = new Server(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  );
  const definitions = tools.map(({ name, title, description, schema }) => ({
    name, title, description, annotations, inputSchema: z.toJSONSchema(schema, { io: 'input' }),
  }));
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: definitions }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const tool = tools.find(t => t.name === params.name);
    return tool ? execute(tool, params.arguments ?? {}) : failure(new DomainError('Unknown tool.'));
  });
  return server;
}
