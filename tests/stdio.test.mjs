import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { cases } from './helpers.mjs';

const bin = fileURLToPath(new URL('../bin/returns-fraud-ops-mcp.mjs', import.meta.url));

test('CLI help and version include version and both canonical links', () => {
  for (const arg of ['--help', '--version']) {
    const { stdout, status } = spawnSync(process.execPath, [bin, arg], { encoding: 'utf8' });
    assert.equal(status, 0);
    assert.ok(stdout.includes('gmv-returns-fraud-ops-mcp v1.0.0'));
    assert.ok(stdout.includes('https://gmv.dev/tools/gmv-returns-fraud-ops-mcp'));
    assert.ok(stdout.includes('https://gmv.dev/tools/gmv-chargeback-dispute-mcp'));
  }
});
test('unknown flags exit with usage on stderr only', () => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [bin, '--oops'], { encoding: 'utf8' });
  assert.equal(status, 2);
  assert.equal(stdout, '');
  assert.match(stderr, /--help/);
});
test('real stdio discovery, dual results and structured errors', async t => {
  const client = new Client({ name: 'offline-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin] }));
  t.after(() => client.close());
  assert.equal(client.getServerVersion().name, 'gmv-returns-fraud-ops-mcp');
  const { tools } = await client.listTools();
  assert.equal(tools.length, 6);
  for (const { name, annotations, inputSchema } of tools) {
    assert.deepEqual(annotations, {
      readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
    });
    assert.equal(inputSchema.type, 'object');
    assert.ok(inputSchema.required.length);
    for (const sample of [...cases.filter(c => c.tool === name), { arguments: {}, expectError: true }]) {
      const response = await client.callTool({ name, arguments: sample.arguments });
      assert.equal(Boolean(response.isError), Boolean(sample.expectError));
      assert.deepEqual(JSON.parse(response.content[0].text), response.structuredContent);
      if (sample.expectError) assert.ok(response.structuredContent.error.code);
    }
  }
});
