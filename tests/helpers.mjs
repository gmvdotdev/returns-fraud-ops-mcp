import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tools } from '../src/server.mjs';
import { execute } from '../src/lib/common.mjs';

export const { cases } = JSON.parse(readFileSync(new URL('../eval/cases.json', import.meta.url)));

export function call(id, overrides = {}, errorCode = null) {
  const example = cases.find(c => c.id === id);
  const tool = tools.find(t => t.name === example.tool);
  const response = execute(tool, { ...example.arguments, ...overrides });
  assert.equal(Boolean(response.isError), Boolean(errorCode), response.content[0].text);
  assert.deepEqual(JSON.parse(response.content[0].text), response.structuredContent);
  if (errorCode) assert.equal(response.structuredContent.error.code, errorCode);
  return response.structuredContent;
}
