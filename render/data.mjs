import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { iconShapes } from './icons.mjs';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Logos are served from this site and anyone can propose one, so an SVG may only draw: drawing elements, no event
// handlers, links only to its own #ids, no outside address, and no entities or CSS escapes (which could spell a tag or a url).
// It reads the file tag by tag, so text such as a quote inside <desc> can never hide an attribute from the checks
const DRAW = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'title', 'desc', 'use', 'symbol', 'pattern', 'filter', 'fegaussianblur', 'feoffset', 'feblend', 'fecolormatrix', 'feflood', 'fecomposite', 'femerge', 'femergenode', 'metadata']);
const ATTR = /\s+([\w:.-]+)\s*=\s*("[^"<>]*"|'[^'<>]*')/gy;
function attrProblem(attr, val) {
  // xml:base would resolve an apparently local #id or url(#id) against another site
  if (/^on|(^|:)base$/i.test(attr)) return `the attribute ${attr}`;
  if (/(^|:)href$/i.test(attr)) return /^["']#/.test(val) ? null : `${attr} to ${val}`;
  // xmlns declarations are names, not requests; any other address could make the browser fetch it (url(), image-set())
  if (!/^xmlns(:|$)/i.test(attr) && /\/\/|url\(\s*(?!['"]?#)|image(-set)?\(/i.test(val)) return `an outside address in ${attr}`;
  return null;
}
export function svgProblem(src) {
  if (/&#|\\|<!ENTITY|<!DOCTYPE|<!\[CDATA\[/i.test(src)) return 'a character reference, a backslash escape, CDATA or a DOCTYPE';
  // Capped and scanned in one pass, so a hostile file cannot make the check slow
  if (src.length > 100_000) return 'more than 100 KB';
  let body = '', i = src.match(/^\s*<\?xml\s[^>]*\?>/)?.[0].length ?? 0;
  for (let j; (j = src.indexOf('<!--', i)) >= 0; i = src.indexOf('-->', j + 4) + 3) {
    if (src.indexOf('-->', j + 4) < 0) return 'an unclosed comment';
    body += src.slice(i, j);
  }
  body += src.slice(i);
  if (body.lastIndexOf('<') > body.lastIndexOf('>')) return 'an unclosed tag';
  for (const [, tag] of body.matchAll(/<([^>]*)>/g)) {
    if (tag.startsWith('/')) continue;
    const name = tag.match(/^[A-Za-z][\w:.-]*/)?.[0];
    if (!name || !DRAW.has(name.toLowerCase())) return `the element <${name ?? tag.slice(0, 20)}>`;
    ATTR.lastIndex = name.length;
    let m, end = name.length;
    while ((m = ATTR.exec(tag))) { const why = attrProblem(m[1], m[2]); if (why) return why; end = ATTR.lastIndex; }
    if (!/^\s*\/?$/.test(tag.slice(end))) return `an attribute it cannot read in <${name}>`;
  }
  return null;
}
const readYaml = f => YAML.parse(fs.readFileSync(ROOT + f, 'utf8'));
// Column order and labels come from data/features.yaml
const FEATURES = readYaml('data/features.yaml');
export const COLUMNS = FEATURES.map(f => [f.id, f.label]);
// The scored columns: every column except the spec version
export const SCORED = COLUMNS.map(([k]) => k).filter(k => k !== 'protocol');
// Harness columns are client designs outside the MCP spec, drawn as their own group
export const HARNESS = new Set(FEATURES.filter(f => f.kind === 'harness').map(f => f.id));
export const TIERS = ['S', 'A', 'B', 'C', 'D'];
export const GROUPS = [['cli', 'CLIs'], ['app', 'Apps and IDEs']];
const MARKS = new Set(['y', 'p', 'n', 'na']);
export const METHODS = new Set(['probe', 'source', 'docs', 'changelog', 'issue']);
// Protocol cell value for hosted clients that do not say which spec version they speak
const NOT_PUBLISHED = 'not published';
// A fix rate needs at least this many non-duplicate issues to be shown
export const MIN_ISSUES = 20;

const CLIENT_KEYS = new Set(['name', 'group', 'tier', 'tier_note', 'note', 'unmaintained', 'logo', 'website', 'docs', 'repo', 'version_checked', 'npm', 'tracker', 'cells']);
const CELL_KEYS = new Set(['value', 'method', 'source', 'evidence', 'summary', 'summary_for', 'checked', 'label', 'quality', 'fallback', 'since']);
const SINCE_KEYS = new Set(['date', 'version', 'source']);
const META_KEYS = new Set(['as_of', 'spec_versions', 'bug_window_start', 'image_note', 'rubric_changes']);
const RUBRIC_CHANGE_KEYS = new Set(['date', 'change', 'why', 'source']);
const TRACKER_KEYS = new Set(['repo', 'mcp_in_title']);
const QUALITIES = new Set(['strong', 'basic']);
const FEATURE_KEYS = new Set(['id', 'label', 'definition', 'ref', 'url', 'spec_date', 'spec_source', 'spec_event', 'milestones', 'kind', 'icon']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HTTPS = /^https:\/\/\S+$/;
// A real calendar day: 2026-02-31 matches the pattern but does not survive the round trip
const isDate = v => typeof v === 'string' && DATE.test(v) && new Date(Date.parse(v + 'T00:00:00Z') || 0).toISOString().slice(0, 10) === v;
// A stray % (not followed by two hex digits) is a broken URL, so it fails here
const isUrl = v => {
  if (typeof v !== 'string' || !HTTPS.test(v)) return false;
  try { decodeURI(v); return true; } catch { return false; }
};
// Names and labels go into FAQ answers that are rendered as Markdown, so they must not carry its markup
const MARKUP = /[*`[\]<>]/;
const slugOf = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Pass { counts: false } to load the clients without data/bugs.json (npm run bugs does this to rebuild it)
export function load({ counts = true } = {}) {
  const meta = readYaml('data/meta.yaml');
  const clients = fs.readdirSync(ROOT + 'data/clients').filter(f => f.endsWith('.yaml') && !f.startsWith('_')).sort()
    .map(f => ({ file: f, ...readYaml('data/clients/' + f) }));
  const data = { ...meta, features: FEATURES, clients };
  const bugs = counts ? JSON.parse(fs.readFileSync(ROOT + 'data/bugs.json', 'utf8')) : null;
  validate(data, bugs);
  const due = dueColumns(data.as_of);
  for (const c of clients) {
    c.slug = c.file.replace(/\.yaml$/, '');
    delete c.file;
    c.overdue = due.filter(k => c.cells[k].value === 'n');
  }
  if (!counts) return { data };
  for (const c of clients) c.fix = fixRate(c, bugs);
  // Group, then tier, then feature score, then name, so a new file lands in a stable place
  const g = c => GROUPS.findIndex(([k]) => k === c.group);
  clients.sort((a, b) => g(a) - g(b) || TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || featureScore(b) - featureScore(a) || a.name.localeCompare(b.name));
  return { data, bugs };
}

// Share of MCP issues opened since the window start that were closed as completed, duplicates removed
function fixRate(client, bugs) {
  if (!client.tracker) return { kind: 'none' };
  const r = bugs.repos[client.tracker.repo];
  const n = r.issues - r.duplicates;
  if (n < MIN_ISSUES) return { kind: 'few', n };
  // ratio drives the rubric and colours; pct is rounded for display only
  return { kind: 'rate', ratio: r.completed / n, pct: Math.round((100 * r.completed) / n), n };
}

// Cards print the summary as plain text, so Markdown would show as literal characters. summary_for pins it to
// the value it describes, so a recheck that changes the value fails here instead of leaving a stale sentence
export function summaryErrors(key, { value, summary, summary_for: written }) {
  const shown = v => (typeof v === 'string' ? v : `a ${typeof v}`);
  if (summary === undefined) return written === undefined ? [] : ['summary_for without a summary: remove it'];
  if (key === 'protocol') return ['the spec version takes no summary'];
  if (written === undefined) return [`summary needs summary_for: the value it was written for (${shown(value)})`];
  if (written !== value) return [`summary was written for ${shown(written)} but the value is now ${shown(value)}: rewrite the summary and set summary_for: ${shown(value)}, or remove both`];
  if (typeof summary !== 'string' || !summary.trim() || summary.length > 160) return ['summary must be one plain sentence of 160 characters or fewer'];
  if (/[\n`*[\]<>\u2013\u2014]/.test(summary)) return ['summary is plain text: no Markdown, HTML, line breaks or em and en dashes'];
  return [];
}

export function validate(data, bugs) {
  const errs = [];
  // Every file in these folders is published, used or not, so all of them are checked
  for (const dir of ['assets/logos', 'assets/icons']) {
    for (const e of fs.readdirSync(ROOT + dir, { withFileTypes: true, recursive: true })) {
      if (e.isDirectory()) continue;
      const at = `${path.relative(ROOT, e.parentPath)}/${e.name}`;
      if (!e.isFile() || !/^([\w.-]+\.(svg|png)|LICENSE)$/.test(e.name)) { errs.push(`${at}: only .svg and .png files and a LICENSE`); continue; }
      const why = e.name.endsWith('.svg') && svgProblem(fs.readFileSync(ROOT + at, 'utf8'));
      if (why) errs.push(`${at}: an SVG may only draw, but it has ${why}`);
    }
  }
  const asOf = String(data.as_of);
  for (const k of Object.keys(data)) if (k !== 'features' && k !== 'clients' && !META_KEYS.has(k)) errs.push(`data/meta.yaml: unknown key ${k}`);
  if (!isDate(data.as_of)) errs.push('data/meta.yaml: as_of must be YYYY-MM-DD');
  const versions = (Array.isArray(data.spec_versions) ? data.spec_versions : []).map(String);
  const descending = versions.every((v, i) => isDate(v) && (i === 0 || v < versions[i - 1]));
  if (!versions.length || !descending || versions[0] > asOf) errs.push('data/meta.yaml: spec_versions must list distinct YYYY-MM-DD revisions, newest first, none after as_of');
  if (!isDate(data.bug_window_start)) errs.push('data/meta.yaml: bug_window_start must be YYYY-MM-DD');
  const ruleDates = new Set();
  if (data.rubric_changes !== undefined && !Array.isArray(data.rubric_changes)) errs.push('data/meta.yaml: rubric_changes must be a list');
  for (const r of Array.isArray(data.rubric_changes) ? data.rubric_changes : []) {
    const at = `data/meta.yaml rubric_changes ${r?.date ?? '(no date)'}`;
    for (const k of Object.keys(r || {})) if (!RUBRIC_CHANGE_KEYS.has(k)) errs.push(`${at}: unknown key ${k}`);
    if (!isDate(r?.date) || String(r.date) > asOf) errs.push(`${at}: date must be YYYY-MM-DD, not after as_of`);
    if (ruleDates.has(String(r?.date))) errs.push(`${at}: one entry per date, so the changelog can tie each tier move to it`);
    ruleDates.add(String(r?.date));
    for (const k of ['change', 'why']) if (typeof r?.[k] !== 'string' || !r[k].trim()) errs.push(`${at}: ${k} must be a sentence`);
    if (!isUrl(r?.source)) errs.push(`${at}: source must be an https URL`);
  }
  const ids = new Set();
  for (const f of data.features) {
    const at = `data/features.yaml ${f.id || '(no id)'}`;
    if (ids.has(f.id)) errs.push(`${at}: duplicate id`);
    if (f.id && (typeof f.id !== 'string' || !/^[a-z0-9_]+$/.test(f.id))) errs.push(`${at}: id must be lowercase letters, digits and underscores, since the site puts it in attributes and URLs`);
    ids.add(f.id);
    for (const k of Object.keys(f)) if (!FEATURE_KEYS.has(k)) errs.push(`${at}: unknown key ${k}`);
    for (const k of ['id', 'label', 'definition', 'ref']) if (!f[k]) errs.push(`${at}: ${k} is empty`);
    if ([f.label, f.ref, f.spec_event].some(v => MARKUP.test(v ?? '') || /[\r\n]/.test(v ?? ''))) errs.push(`${at}: label, ref and spec_event are one line of plain text: no *, \`, [, ], < or >`);
    if (/[()[\]<>]/.test(f.url ?? '')) errs.push(`${at}: url must not contain brackets or parentheses, which break its Markdown link in the FAQ`);
    if (f.kind !== undefined && f.kind !== 'harness') errs.push(`${at}: kind must be harness when set`);
    const icon = iconShapes(f.icon);
    if (icon.error) errs.push(`${at}: ${icon.error}`);
    else if (data.features.some(o => o !== f && o.icon === f.icon)) errs.push(`${at}: icon ${f.icon} is already used by another column, so the two would look the same`);
    if (!isUrl(f.url)) errs.push(`${at}: url must be an https URL`);
    if (f.spec_date !== undefined && (!isDate(f.spec_date) || !isUrl(f.spec_source))) errs.push(`${at}: spec_date must be YYYY-MM-DD with an https spec_source`);
    if (f.spec_date !== undefined && !f.spec_event) errs.push(`${at}: spec_date needs a spec_event that says what happened on that date`);
    if (f.spec_date !== undefined && String(f.spec_date) > String(data.as_of)) errs.push(`${at}: spec_date is after as_of`);
    if (f.milestones !== undefined && !Array.isArray(f.milestones)) errs.push(`${at}: milestones must be a list`);
    for (const [i, m] of (Array.isArray(f.milestones) ? f.milestones : []).entries()) {
      const mat = `${at} milestones[${i}]`;
      for (const k of Object.keys(m ?? {})) if (!['date', 'event', 'source'].includes(k)) errs.push(`${mat}: unknown key ${k}`);
      if (!isDate(m?.date) || String(m.date) > String(data.as_of)) errs.push(`${mat}: date must be YYYY-MM-DD, not after as_of`);
      if (!isUrl(m?.source)) errs.push(`${mat}: source must be an https URL`);
      if (typeof m?.event !== 'string' || !m.event.trim() || MARKUP.test(m.event) || /[\r\n]/.test(m.event)) errs.push(`${mat}: event is one line of plain text: no *, \`, [, ], < or >`);
      // Strictly after spec_date and the milestone before it: a milestone's changelog key is its feature and date, so
      // two on one date would share an anchor and a feed id
      const prev = i ? f.milestones[i - 1]?.date : f.spec_date;
      if (prev !== undefined && String(m?.date) <= String(prev)) errs.push(`${mat}: date must come after ${i ? 'the milestone before it' : 'spec_date'} (${prev})`);
    }
  }
  if (!ids.has('protocol')) errs.push('data/features.yaml: the protocol column is required');
  const firstHarness = data.features.findIndex(f => f.kind === 'harness');
  if (firstHarness >= 0 && data.features.slice(firstHarness).some(f => f.kind !== 'harness')) errs.push('data/features.yaml: harness features must come after every spec feature');
  if (bugs) {
    if (String(bugs.window_start) !== String(data.bug_window_start)) errs.push(`data/bugs.json window_start ${bugs.window_start} does not match bug_window_start ${data.bug_window_start}. Run npm run bugs.`);
    for (const [repo, r] of Object.entries(bugs.repos || {})) {
      const ok = ['issues', 'completed', 'duplicates'].every(k => Number.isInteger(r[k]) && r[k] >= 0) && r.completed + r.duplicates <= r.issues;
      if (!ok) errs.push(`data/bugs.json ${repo}: counts must be non-negative integers with completed + duplicates <= issues`);
    }
  }
  const seen = new Set();
  for (const c of data.clients) {
    const at = `data/clients/${c.file}`;
    if (!c.name) { errs.push(`${at}: name is required`); continue; }
    if (MARKUP.test(c.name) || /[\r\n]/.test(c.name)) errs.push(`${at}: name is one line of plain text: no *, \`, [, ], < or >`);
    if (c.tier_note !== undefined && (typeof c.tier_note !== 'string' || !c.tier_note.trim() || c.tier_note.trim().includes('\n'))) errs.push(`${at}: tier_note must be one line, since the client page renders it inline`);
    if (c.file !== slugOf(c.name) + '.yaml') errs.push(`${at}: file name must be ${slugOf(c.name)}.yaml for "${c.name}"`);
    if (seen.has(c.name)) errs.push(`${at}: duplicate name ${c.name}`);
    seen.add(c.name);
    for (const k of Object.keys(c)) if (k !== 'file' && !CLIENT_KEYS.has(k)) errs.push(`${at}: unknown key ${k}`);
    if (!GROUPS.some(([g]) => g === c.group)) errs.push(`${at}: group must be cli or app`);
    if (!TIERS.includes(c.tier)) errs.push(`${at}: tier must be one of ${TIERS.join(' ')}`);
    // A bare file name keeps the renderer inside assets/logos
    if (!/^[\w-]+\.(svg|png)$/.test(c.logo || '') || !fs.existsSync(ROOT + 'assets/logos/' + c.logo)) errs.push(`${at}: logo must be the name of a .svg or .png file in assets/logos`);
    if (!isUrl(c.website)) errs.push(`${at}: website must be an https URL`);
    for (const k of ['docs', 'repo']) if (c[k] != null && !isUrl(c[k])) errs.push(`${at}: ${k} must be an https URL or null`);
    if (c.tracker != null) {
      for (const k of Object.keys(c.tracker)) if (!TRACKER_KEYS.has(k)) errs.push(`${at}: unknown tracker key ${k}`);
      if (!/^[\w.-]+\/[\w.-]+$/.test(c.tracker.repo || '')) errs.push(`${at}: tracker.repo must be owner/name`);
      if (typeof c.tracker.mcp_in_title !== 'boolean') errs.push(`${at}: tracker.mcp_in_title must be true or false`);
    }
    if (bugs && c.tracker && !bugs.repos?.[c.tracker.repo]) errs.push(`${at}: no counts for ${c.tracker.repo} in data/bugs.json`);
    for (const k of Object.keys(c.cells || {})) if (!ids.has(k)) errs.push(`${at}: unknown cell ${k}`);
    for (const [key] of COLUMNS) {
      const cell = c.cells?.[key];
      const ca = `${at} ${key}`;
      if (!cell) { errs.push(`${at}: missing cell ${key}`); continue; }
      for (const k of Object.keys(cell)) if (!CELL_KEYS.has(k)) errs.push(`${ca}: unknown key ${k}`);
      if (key !== 'protocol' && !MARKS.has(cell.value)) errs.push(`${ca}: value must be y, p, n or na`);
      if (cell.value === 'na' && !(key === 'apps' && c.group === 'cli')) errs.push(`${ca}: na is only for the apps cell of a CLI`);
      if (key === 'protocol' && cell.value !== NOT_PUBLISHED && !data.spec_versions?.includes(String(cell.value))) errs.push(`${ca}: value must be in spec_versions or "${NOT_PUBLISHED}"`);
      if (cell.quality !== undefined && !QUALITIES.has(cell.quality)) errs.push(`${ca}: quality must be strong or basic`);
      if (!METHODS.has(cell.method)) errs.push(`${ca}: method must be one of ${[...METHODS].join(', ')}`);
      if (!isUrl(cell.source)) errs.push(`${ca}: source must be an https URL`);
      if (typeof cell.evidence !== 'string' || !cell.evidence.trim()) errs.push(`${ca}: evidence must be non-empty text`);
      errs.push(...summaryErrors(key, cell).map(e => `${ca}: ${e}`));
      if (!isDate(cell.checked)) errs.push(`${ca}: checked must be YYYY-MM-DD`);
      else if (String(cell.checked) > asOf) errs.push(`${ca}: checked ${cell.checked} is after as_of ${asOf}`);
      if (cell.since !== undefined) {
        const s = cell.since || {};
        for (const k of Object.keys(s)) if (!SINCE_KEYS.has(k)) errs.push(`${ca}.since: unknown key ${k}`);
        if (key !== 'protocol' && ['n', 'na'].includes(cell.value)) errs.push(`${ca}.since: only y or p cells take a since date`);
        if (key === 'list_changed') errs.push(`${ca}.since: list_changed predates the history charts, so it takes no since date`);
        if (!isDate(s.date)) errs.push(`${ca}.since: date must be YYYY-MM-DD`);
        else if (String(s.date) > asOf) errs.push(`${ca}.since: date ${s.date} is after as_of ${asOf}`);
        if (!isUrl(s.source)) errs.push(`${ca}.since: source must be an https URL`);
        // The version is printed in Markdown tables and the Atom feed, so it is held to version characters
        if (s.version !== undefined && (typeof s.version !== 'string' || !/^[\w.+-]{1,40}$/.test(s.version))) errs.push(`${ca}.since: version must be a quoted version string, for example "1.102"`);
      }
    }
  }
  if (errs.length) throw new Error('data/ is invalid:\n  ' + errs.join('\n  '));
}

// Spec version freshness: current (g), one behind (a), older (rd), not published (x)
export function protocolGrade(v, versions) {
  const i = versions.indexOf(String(v));
  return i === 0 ? 'g' : i === 1 ? 'a' : i > 1 ? 'rd' : 'x';
}

export function formatDate(iso) {
  return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// Overdue features (methodology/RUBRIC.md): a spec column with no spec_date has been in the spec from the start, so is always due
export const DUE_MONTHS = 2;
export const OVERDUE_PENALTY = 0.5;
// History snapshots before this day were scored without the rule
export const OVERDUE_SINCE = '2026-12-08';
export const SCORE_STEP = Math.min(0.5, OVERDUE_PENALTY);

// Calendar months, clamped to the last day: two months after 31 Jul is 30 Sep, not 1 Oct
export const addMonths = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
};

export function dueColumns(asOf, features = FEATURES) {
  if (String(asOf) < OVERDUE_SINCE) return [];
  // A spec_event that names a draft dates a draft, not an official release, so the feature is not due yet
  return features.filter(f => f.id !== 'protocol' && f.kind !== 'harness' && !/\bdraft\b/i.test(f.spec_event ?? '')
    && (!f.spec_date || addMonths(String(f.spec_date), DUE_MONTHS) <= String(asOf))).map(f => f.id);
}

// Feature score: y = 1, p = 0.5 across every column except the spec version, less the overdue penalty, never below 0
export const baseScore = c => SCORED.reduce((s, k) => s + ({ y: 1, p: 0.5 }[c.cells[k].value] || 0), 0);
export const overdueOff = c => OVERDUE_PENALTY * (c.overdue?.length ?? 0);
export const featureScore = c => Math.max(0, baseScore(c) - overdueOff(c));

// S needs this share of the feature columns, so the bar rises when a column is added
export const S_SHARE = 0.6;
export const S_POINTS = Math.ceil((S_SHARE * SCORED.length) / SCORE_STEP) * SCORE_STEP;

// The rubric in methodology/RUBRIC.md, in order: the first rule that matches sets the tier
const RULES = [
  { id: 'inactive', tier: 'D', when: m => m.unmaintained || (m.score <= 1 && m.spec === 'rd') },
  { id: 'top', tier: 'S', when: m => m.score >= m.sBar && (m.spec === 'g' || m.spec === 'a') },
  { id: 'lagging', tier: 'C', when: m => m.score >= 3 && m.spec === 'rd' && m.lowFix },
  { id: 'unverified', tier: 'B', when: m => m.score >= 3 && m.spec === 'x' && m.noTracker },
  { id: 'solid', tier: 'A', when: m => m.score >= 3 },
  { id: 'some', tier: 'B', when: m => m.score >= 2 },
  { id: 'few', tier: 'C', when: () => true },
];

// The rule that matches a set of rubric inputs. It takes inputs, not a client, so rubricLifts can try a change
function applyRubric(m) {
  const rule = RULES.find(r => r.when(m));
  return { ...m, rule: rule.id, tier: rule.tier };
}

// The inputs the rubric reads, and the rule that placed the client
export function rubric(c, versions) {
  return applyRubric({
    score: featureScore(c),
    spec: protocolGrade(c.cells.protocol.value, versions),
    sBar: S_SHARE * SCORED.length,
    lowFix: c.fix.kind === 'rate' && c.fix.ratio < 0.15,
    noTracker: c.fix.kind === 'none',
    unmaintained: Boolean(c.unmaintained),
  });
}

// Each single change that would lift a client a tier, with the tier it reaches: the rubric run again with one input improved
export function rubricLifts(r) {
  const tierIf = change => applyRubric({ ...r, ...change }).tier;
  const lifts = change => TIERS.indexOf(tierIf(change)) < TIERS.indexOf(r.tier);
  const out = [];
  for (let s = r.score + SCORE_STEP; s <= SCORED.length; s += SCORE_STEP) if (lifts({ score: s })) { out.push({ change: 'score', by: s - r.score, tier: tierIf({ score: s }) }); break; }
  if (r.spec !== 'g' && r.spec !== 'a' && lifts({ spec: 'a' })) out.push({ change: 'spec', tier: tierIf({ spec: 'a' }) });
  if (r.lowFix && lifts({ lowFix: false })) out.push({ change: 'fix', tier: tierIf({ lowFix: false }) });
  if (r.noTracker && lifts({ noTracker: false })) out.push({ change: 'tracker', tier: tierIf({ noTracker: false }) });
  if (r.unmaintained && lifts({ unmaintained: false })) out.push({ change: 'maintained', tier: tierIf({ unmaintained: false }) });
  return out;
}

// The tier the rubric gives a client. A client may sit elsewhere only with a tier_note.
export function rubricTier(c, versions) {
  return rubric(c, versions).tier;
}

export function tierMismatches(data) {
  return data.clients
    .map(c => ({ name: c.name, tier: c.tier, rubric: rubricTier(c, data.spec_versions), note: c.tier_note }))
    .filter(m => m.tier !== m.rubric);
}
