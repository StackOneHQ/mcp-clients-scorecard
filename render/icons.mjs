// Feature icons: one Lucide icon per column (the `icon` field in data/features.yaml), vendored unchanged in
// assets/icons/features/ with Lucide's ISC license. Each page carries them once as a sprite of <symbol>s and draws one
// with <use> wherever it names a feature, so the stroke follows the text colour and app.js can reuse them.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Its own root, so render/data.mjs can import this file without an import cycle
const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const ICON_DIR = 'assets/icons/features/';

// Only plain shapes get into the pages, so a vendored file cannot carry a script, a link or an event handler
const SHAPES = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);
const ATTRS = new Set(['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'x2', 'y1', 'y2', 'points', 'fill']);
const okValue = (k, v) => (k === 'fill' ? v === 'none' || v === 'currentColor' : /^[\d\s.,a-zA-Z-]*$/.test(v));

// The inner shapes of one vendored icon, or an error that says what is wrong with it
export function iconShapes(name) {
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(name)) return { error: 'icon must be a Lucide icon name in kebab case' };
  const file = `${ICON_DIR}${name}.svg`;
  if (!fs.existsSync(ROOT + file)) return { error: `${file} is missing: download it from lucide-static (see ${ICON_DIR}LICENSE)` };
  const bad = { error: `${file} holds something other than a 24 by 24 SVG of plain shapes` };
  let src = fs.readFileSync(ROOT + file, 'utf8');
  for (let i = src.indexOf('<!--'); i >= 0; i = src.indexOf('<!--')) {
    const j = src.indexOf('-->', i);
    if (j < 0) return bad;
    src = src.slice(0, i) + src.slice(j + 3);
  }
  src = src.trim();
  const open = src.indexOf('>');
  if (!src.startsWith('<svg') || !src.endsWith('</svg>') || !src.slice(0, open).includes('viewBox="0 0 24 24"')) return bad;
  const [before, ...tags] = src.slice(open + 1, -'</svg>'.length).split('<');
  if (before.trim() || !tags.length) return bad;
  const shapes = [];
  for (const raw of tags) {
    const end = raw.lastIndexOf('/>');
    if (end < 0 || raw.slice(end + 2).trim()) return bad;
    const tag = raw.match(/^[a-z]+/)?.[0];
    // Split on quotes: names (` d=`) and values alternate, and only whitespace may follow the last value
    const parts = raw.slice(tag?.length ?? 0, end).split('"');
    if (!SHAPES.has(tag) || parts.length % 2 === 0 || parts.at(-1).trim()) return bad;
    const pairs = [];
    for (let i = 0; i < parts.length - 1; i += 2) {
      const k = parts[i].trim().slice(0, -1), v = parts[i + 1];
      if (!parts[i].trim().endsWith('=') || !ATTRS.has(k) || !okValue(k, v)) return bad;
      pairs.push(` ${k}="${v}"`);
    }
    shapes.push(`<${tag}${pairs.join('')}/>`);
  }
  return { shapes: shapes.join('') };
}

// The sprite for a page: one <symbol id="fi-<feature id>"> per feature (ids are checked to be [a-z0-9_])
export const sprite = features => `<svg class="sprite" aria-hidden="true" focusable="false"><defs>${features.map(f => `<symbol id="fi-${f.id}" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapesOf(f)}</g></symbol>`).join('')}</defs></svg>`;
// Every page carries the sprite, so each icon is read once per build here; iconShapes itself always reads the file
const sprited = new Map();
const shapesOf = f => {
  if (!sprited.has(f.icon)) {
    const { shapes, error } = iconShapes(f.icon);
    if (error) throw new Error(`data/features.yaml ${f.id}: ${error}`);
    sprited.set(f.icon, shapes);
  }
  return sprited.get(f.icon);
};

// One feature's icon as HTML: decorative, sized by CSS through its class; `extra` is attribute markup the caller escaped
export const fi = (k, cls = 'fi', extra = '') => `<svg class="${cls}" aria-hidden="true" focusable="false"${extra}><use href="#fi-${k}"/></svg>`;
