// Merge the probe log of each CLI's phase into one, keeping from each phase only the lines of the CLI that ran in it:
// every phase runs package code that could write its own log, so a CLI must not be able to report for another
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PHASE_LABELS = {
  claude: ['@anthropic-ai/claude-code'],
  codex: ['@openai/codex'],
  antigravity: ['antigravity-cli'],
  opencode: ['@opencode/cli'],
  droid: ['@factory/cli'],
  copilot: ['@github/copilot', '@github/copilot --experimental'],
};
const MAX_BYTES = 20 << 20;

export function ownLines(text, labels) {
  return text.split('\n').filter(line => {
    try { return labels.includes(JSON.parse(line).label); } catch { return false; }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  const lines = [];
  for (const [phase, labels] of Object.entries(PHASE_LABELS)) {
    const file = path.join(dir, phase, 'probe.log');
    // A FIFO or a symlink there would block the read or reach outside the folder; a huge file would exhaust memory
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!st?.isFile() || st.size > MAX_BYTES) continue;
    for (const line of ownLines(fs.readFileSync(file, 'utf8'), labels)) lines.push(line);
  }
  fs.writeFileSync(out, lines.join('\n') + '\n');
}
