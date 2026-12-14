// Collects the settings text run.sh saved per CLI into data/cli-settings.json, so a new or removed setting shows as a diff
import fs from 'node:fs';
import path from 'node:path';

const [dir, out] = process.argv.slice(2);
// Terminal colour codes and trailing spaces would make every run look changed
const clean = text => text.replace(/\x1b\[[0-9;]*m/g, '').split('\n').map(l => l.trimEnd()).filter(Boolean);
// Server-side model lists change when a provider adds or retires a model, so they are not settings
const isModelItem = l => /^    - "[^"]+"$/.test(l);
const dropModelList = lines => { const out = []; let inModel = false; for (const l of lines) { if (/^  `model`:/.test(l)) { inModel = true; out.push(l); continue; } if (inModel && isModelItem(l)) continue; inModel = false; out.push(l); } return out; };
// Clients with no new snapshot keep their last one
const clients = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.txt')).sort()) {
  const lines = dropModelList(clean(fs.readFileSync(path.join(dir, file), 'utf8')));
  if (lines.length) clients[path.basename(file, '.txt')] = lines;
}
fs.writeFileSync(out, JSON.stringify(Object.fromEntries(Object.entries(clients).sort()), null, 2) + '\n');
console.log(`settings: ${Object.entries(clients).map(([k, v]) => `${k} ${v.length} lines`).join(', ')}`);
