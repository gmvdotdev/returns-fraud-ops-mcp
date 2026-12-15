#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createReturnsFraudOpsServer, SERVER_NAME, SERVER_VERSION, tools } from '../src/server.mjs';
import { pkg } from '../src/lib/common.mjs';

const args = process.argv.slice(2);
const banner = `${SERVER_NAME} v${SERVER_VERSION}
Documentation: ${pkg.homepage}
Related: ${pkg.links.chargebacks}`;

if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
  console.log(`${banner}

Usage: ${SERVER_NAME} [--help | --version]
With no flags, start the offline, read-only MCP server over stdio.

${tools.map(t => `  ${t.name}  ${t.title}`).join('\n')}`);
} else if (args.length === 1 && ['--version', '-v'].includes(args[0])) {
  console.log(banner);
} else if (args.length) {
  console.error(`Unknown arguments. Run ${SERVER_NAME} --help.`);
  process.exitCode = 2;
} else {
  const server = createReturnsFraudOpsServer();
  process.stdout.on('error', err => {
    if (err.code === 'EPIPE') process.exit(0);
    throw err;
  });
  await server.connect(new StdioServerTransport());
  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
