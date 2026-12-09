// npm test: a CLI's phase can only report for that CLI
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownLines } from './merge.mjs';

test('a phase keeps only its own CLI\'s log lines', () => {
  const log = [
    JSON.stringify({ label: '@anthropic-ai/claude-code', method: 'initialize' }),
    JSON.stringify({ label: '@openai/codex', method: 'initialize' }),
    'not json',
    JSON.stringify({ label: '@github/copilot --experimental', method: 'skills/list' }),
  ].join('\n');
  assert.deepEqual(ownLines(log, ['@anthropic-ai/claude-code']).map(l => JSON.parse(l).label), ['@anthropic-ai/claude-code']);
  assert.deepEqual(ownLines(log, ['@github/copilot', '@github/copilot --experimental']).length, 1);
});
