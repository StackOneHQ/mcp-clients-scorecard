// Drops the server-side model list that a CLI prints under its `model` setting. Providers add and retire models, so a list that changes on its own is not a settings change.
const isModelItem = (line) => /^    - "[^"]+"$/.test(line);

export function dropModelList(lines) {
  const out = [];
  let inModel = false;
  for (const line of lines) {
    if (/^  `model`:/.test(line)) { inModel = true; out.push(line); continue; }
    if (inModel && isModelItem(line)) continue;
    inModel = false;
    out.push(line);
  }
  return out;
}
