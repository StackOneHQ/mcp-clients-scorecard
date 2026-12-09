// npm test: a CLI's phase can only report for that CLI
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

test('a log of 150,000 lines merges without overflowing the call stack', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-'));
  fs.mkdirSync(path.join(dir, 'claude'));
  const line = JSON.stringify({ label: '@anthropic-ai/claude-code', method: 'tools/list' });
  fs.writeFileSync(path.join(dir, 'claude', 'probe.log'), Array(150000).fill(line).join('\n'));
  execFileSync('node', [new URL('merge.mjs', import.meta.url).pathname, dir, path.join(dir, 'out.log')]);
  assert.equal(fs.readFileSync(path.join(dir, 'out.log'), 'utf8').trim().split('\n').length, 150000);
});
