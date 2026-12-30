import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load, METHODS, COLUMNS, SCORED, S_SHARE, S_POINTS, SCORE_STEP, OVERDUE_PENALTY, OVERDUE_SINCE, DUE_MONTHS, addMonths, dueColumns, baseScore, featureScore, overdueOff, rubric, rubricLifts, rubricTier, summaryErrors, formatDate, svgProblem, validate } from './data.mjs';
import { buildSite, glance, FROM, firstSentence, median, adoptionMarkdown } from './site.mjs';
import { changelog, splitRecent, recentCutoff, forFeature, KINDS, CHANGES_PAGE } from './changelog.mjs';
import { evidenceHtml } from './evidence.mjs';
import { attr, esc } from './images.mjs';

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'site-test-'));
const SHA = 'c0ffee0000000000000000000000000000000000';
process.env.SITE_COMMIT = SHA;
const built = buildSite(out);
delete process.env.SITE_COMMIT;
after(() => fs.rmSync(out, { recursive: true, force: true }));
const read = f => fs.readFileSync(path.join(out, f), 'utf8');
const { data } = load();
const href = url => `href="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;

test('version.json falls back to the commit Workers Builds sets', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-ci-'));
  process.env.WORKERS_CI_COMMIT_SHA = 'feed000000000000000000000000000000000000';
  try {
    buildSite(dir);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8')).commit, process.env.WORKERS_CI_COMMIT_SHA);
  } finally {
    delete process.env.WORKERS_CI_COMMIT_SHA;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('every client gets a page that links the source of every cell', () => {
  for (const c of data.clients) {
    const html = read(`clients/${c.slug}/index.html`);
    for (const [k] of COLUMNS) assert.ok(html.includes(href(c.cells[k].source)), `${c.slug} ${k}`);
  }
});

test('the home page links every client and the sitemap lists every page', () => {
  const home = read('index.html');
  const sitemap = read('sitemap.xml');
  for (const c of data.clients) {
    assert.ok(home.includes(`href="/clients/${c.slug}/"`), c.slug);
    assert.ok(sitemap.includes(`/clients/${c.slug}/</loc>`), c.slug);
  }
});

const FEATURE_IDS = data.features.map(f => f.id).filter(k => k !== 'protocol');
const pages = ['index.html', '404.html', 'features/index.html', ...data.clients.map(c => `clients/${c.slug}/index.html`), ...FEATURE_IDS.map(k => `features/${k}/index.html`)];

// worker/index.js sets a Content-Security-Policy without 'unsafe-inline', so the browser would drop these.
// JSON-LD is data, never run, so CSP leaves it alone.
test('pages carry no inline styles or scripts', () => {
  for (const p of pages) assert.doesNotMatch(read(p), /\sstyle=|<script(?![^>]*\b(src=|type="application\/ld\+json"))|\son[a-z]+=/, p);
});

test('every page has valid JSON-LD, and every indexed page a Markdown copy', () => {
  for (const p of pages.filter(p => p !== '404.html')) {
    const html = read(p);
    const ld = html.match(/<script type="application\/ld\+json">([^<]*)<\/script>/);
    assert.ok(ld, p);
    const types = JSON.parse(ld[1])['@graph'].map(n => n['@type']);
    assert.ok(types.includes('FAQPage') && types.includes('Organization'), `${p}: ${types}`);
    const md = html.match(/<link rel="alternate" type="text\/markdown" href="([^"]+)">/);
    assert.ok(md && fs.existsSync(path.join(out, md[1])), p);
  }
  assert.ok(read('llms-full.txt').includes(data.clients[0].name));
  assert.match(read('robots.txt'), /Content-Signal: search=yes/);
  for (const c of data.clients) assert.ok(read('sitemap.md').includes(`/clients/${c.slug}/index.md`), c.slug);
});

test('the worker serves Markdown to agents and sets the security headers', async () => {
  const { default: worker } = await import('../worker/index.js');
  const ASSETS = { fetch: async req => new Response(new URL(req.url).pathname.endsWith('.md') ? `# ${new URL(req.url).pathname}` : '<!doctype html>', { headers: { 'Content-Type': 'text/html' } }) };
  for (const [u, headers, file] of [
    ['https://x.dev/clients/codex/', { Accept: 'text/markdown' }, '/clients/codex/index.md'],
    ['https://x.dev/clients/codex/', { 'User-Agent': 'Mozilla/5.0 (compatible; Claude-User/1.0)' }, '/clients/codex/index.md'],
    ['https://x.dev/clients/codex.md', {}, '/clients/codex/index.md'],
    ['https://x.dev/sitemap.md', {}, '/sitemap.md'],
    ['https://x.dev//evil.dev/', { Accept: 'text/markdown' }, '/evil.dev/index.md'],
  ]) {
    const md = await worker.fetch(new Request(u, { headers }), { ASSETS });
    assert.equal(md.headers.get('Content-Type'), 'text/markdown; charset=utf-8', u);
    assert.equal(await md.text(), `# ${file}`, u);
  }
  const google = await worker.fetch(new Request('https://x.dev/', { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' } }), { ASSETS });
  assert.equal(await google.text(), '<!doctype html>');
  const html = await worker.fetch(new Request('https://x.dev/'), { ASSETS });
  assert.match(html.headers.get('Content-Security-Policy'), /script-src 'self'/);
  assert.equal(html.headers.get('Link'), '</index.md>; rel="alternate"; type="text/markdown"');
  assert.match(html.headers.get('Vary'), /Accept/);
});

test('the worker leaves error responses alone: no Markdown type, long cache, CORS or Link', async () => {
  const { default: worker } = await import('../worker/index.js');
  const ASSETS = { fetch: async () => new Response('<!doctype html>', { status: 404, headers: { 'Content-Type': 'text/html' } }) };
  for (const [u, accept] of [['https://x.dev/nope/index.md'], ['https://x.dev/style.css?v=1'], ['https://x.dev/badges/nope.svg'], ['https://x.dev/nope/', 'text/markdown']]) {
    const res = await worker.fetch(new Request(u, { headers: accept ? { Accept: accept } : {} }), { ASSETS });
    assert.equal(res.status, 404, u);
    assert.equal(res.headers.get('Content-Type'), 'text/html', u);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null, u);
    assert.equal(res.headers.get('Link'), null, u);
    assert.doesNotMatch(res.headers.get('Cache-Control') || '', /immutable/, u);
    assert.match(res.headers.get('Content-Security-Policy'), /default-src 'self'/, u);
  }
});

test('the FAQ names the newest spec revision as current', () => {
  assert.match(read('index.html'), new RegExp(`The current MCP spec is ${data.spec_versions[0]}[^<]*\\. (<strong>\\d+ of ${data.clients.length}</strong> clients speak it|None of the)`));
});

test('the home FAQ leads with the informative questions, then one row per feature', () => {
  const html = read('index.html');
  const qs = [...html.matchAll(/<h3>(.*?)<\/h3>/g)].map(m => m[1]).filter(q => q.endsWith('?'));
  assert.equal(qs[0], 'What is the best MCP client?');
  const live = qs.indexOf('When did each MCP feature go live, and which client shipped it first?');
  const firstRow = qs.findIndex(q => q.startsWith('Which MCP clients support '));
  assert.ok(live > 0 && live < firstRow, 'go-live question comes before the per-feature rows');
  assert.equal(qs.filter(q => q.startsWith('Which MCP clients support ') && q !== 'Which MCP clients support the latest MCP spec?').length, data.features.filter(f => f.id !== 'protocol').length);
  assert.equal((html.match(/<details class="fq"/g) || []).length, data.features.filter(f => f.id !== 'protocol').length, 'each feature row carries a meter');
});

test('only harness features are called outside the MCP spec', () => {
  for (const f of data.features.filter(x => x.id !== 'protocol')) {
    const page = read(`features/${f.id}/index.html`);
    if (f.kind !== 'harness') assert.doesNotMatch(page, /is not part of the MCP spec/, f.id);
  }
  const outside = read('index.html').match(/([^.>]*) are not in the MCP spec: they are how a client handles tools/)[1];
  for (const f of data.features.filter(x => x.id !== 'protocol' && x.kind !== 'harness')) assert.ok(!outside.includes(f.label), f.label);
});

test('client summaries read as plain sentences', () => {
  for (const c of data.clients) {
    const html = read(`clients/${c.slug}/index.html`);
    const lead = html.match(/<p class="csum-lead">(.*?)<\/p>/)[1];
    assert.equal(lead.replace(/<[^>]+>/g, ''), `${c.name.replace(/&/g, '&amp;')} is ${c.tier} tier on the MCP clients scorecard as of ${formatDate(data.as_of)}.`, c.slug);
    // The full sentences stay in the description, the WebPage JSON-LD and the Markdown copy
    const desc = html.match(/<meta name="description" content="([^"]*)"/)[1];
    assert.match(desc, /^.+ is [SABCD] tier on the MCP clients scorecard as of .+\. Every cell links to a dated source\.$/, c.slug);
    assert.doesNotMatch(desc, /not published \(|are ,|\(undefined\)/, c.slug);
    assert.ok(read(`clients/${c.slug}/index.md`).includes(`> ${c.name} is ${c.tier} tier on the MCP clients scorecard`), c.slug);
  }
});

test('the client summary shows every feature as a chip under its value, each linking to its check card', () => {
  const ROW = { y: 'Supports', p: 'Partly supports', n: 'Does not support' };
  for (const c of data.clients) {
    const html = read(`clients/${c.slug}/index.html`);
    const sum = html.slice(html.indexOf('<section class="csum"'), html.indexOf('</section>', html.indexOf('<section class="csum"')));
    for (const [k, l] of COLUMNS) {
      assert.ok(html.includes(`<article class="check v-`) && html.includes(`id="check-${k}"`), `${c.slug} ${k}: the card the chip links to`);
      const v = c.cells[k].value;
      if (k === 'protocol') { assert.ok(sum.includes('<a class="chip spec" href="#check-protocol">'), c.slug); continue; }
      const chip = `<a class="chip" href="#check-${k}"><svg class="fi" aria-hidden="true" focusable="false"><use href="#fi-${k}"/></svg>${l}</a>`;
      if (v === 'na') { assert.ok(!sum.includes(chip), `${c.slug} ${k}: n/a is not listed`); continue; }
      const row = sum.match(new RegExp(`<div class="v-${v}"><dt><img src="/assets/icons/${v}.svg" alt="" width="16" height="16">${ROW[v]}<span class="n">(\\d+)</span></dt><dd>(.*?)</dd></div>`));
      assert.ok(row, `${c.slug} ${k}: a ${ROW[v]} row`);
      assert.ok(row[2].includes(chip), `${c.slug} ${k} under ${ROW[v]}`);
      assert.equal(+row[1], (row[2].match(/class="chip"/g) || []).length, `${c.slug}: the row count matches its chips`);
    }
  }
});

test('the client page offers the badge near the top, with the same snippets as before and no second copy lower down', () => {
  for (const c of data.clients) {
    const html = read(`clients/${c.slug}/index.html`);
    const url = `https://mcpclients.dev/clients/${c.slug}/`, badge = `https://mcpclients.dev/badges/${c.slug}.svg`;
    const md = `[![MCP clients scorecard: tier ${c.tier}](${badge})](${url})`;
    const tag = `<a href="${url}"><img src="${badge}" alt="MCP clients scorecard: tier ${c.tier}"></a>`;
    const embed = html.match(/<details class="embed" id="embed" data-pop><summary[^>]*><img src="\/badges\/([\w-]+)\.svg"[^>]*><span>Embed<\/span><\/summary>([\s\S]*?)<\/details>/);
    assert.ok(embed, c.slug);
    assert.equal(embed[1], c.slug);
    for (const s of [md, tag, url]) assert.ok(embed[2].includes(`data-copy="${attr(s)}"`) && embed[2].includes(`<pre>${esc(s)}</pre>`), `${c.slug}: ${s}`);
    assert.ok(html.indexOf('class="embed"') < html.indexOf('class="csum"'), `${c.slug}: the badge comes before the summary`);
    assert.equal(html.match(/<img src="\/badges\//g)?.length ?? 0, 1, `${c.slug}: one badge on the page`);
    assert.ok(!html.includes('Show your tier</h2>'), c.slug);
  }
});

test('a feature page opens with the counts, and its first question still names every client', () => {
  for (const f of data.features.filter(x => x.id !== 'protocol')) {
    const html = read(`features/${f.id}/index.html`);
    const y = data.clients.filter(c => c.cells[f.id].value === 'y'), p = data.clients.filter(c => c.cells[f.id].value === 'p');
    const lead = html.match(/<p class="fanswer">(.*?)<\/p>/)[1];
    assert.ok(lead.startsWith(y.length ? `<strong>${y.length} of ${data.clients.length}</strong> MCP clients support` : 'None of the'), f.id);
    assert.equal(lead.includes(`<strong>${p.length}</strong> support`), p.length > 0, f.id);
    const faq = html.slice(html.indexOf('<section id="faq"'));
    for (const c of [...y, ...p]) assert.ok(faq.includes(c.name.replace(/&/g, '&amp;')), `${f.id}: ${c.name} named in the FAQ`);
  }
});

test('each client ships its rendered evidence for the compare cells app.js adds, the same HTML the server cells carry', () => {
  for (const c of data.clients) {
    const ev = JSON.parse(read(`clients/${c.slug}/evidence.json`));
    assert.deepEqual(Object.keys(ev), COLUMNS.map(([k]) => k), c.slug);
    for (const [k] of COLUMNS) assert.equal(ev[k], evidenceHtml(c.cells[k].evidence), `${c.slug} ${k}`);
    const html = read(`clients/${c.slug}/index.html`);
    assert.equal(html.match(new RegExp(`data-cell="${c.slug}:tasks"[^>]* data-evh="([^"]*)"`))[1], attr(ev.tasks), `${c.slug}: matches the server-drawn cell`);
  }
});

test('a client page compares it with its closest peers without JS, and the picker and dialog need no select', () => {
  for (const c of data.clients) {
    const html = read(`clients/${c.slug}/index.html`);
    const sec = html.slice(html.indexOf('<section id="compare"'), html.indexOf('</section>', html.indexOf('<section id="compare"')));
    assert.ok(sec, c.slug);
    assert.ok(html.includes('href="#compare" data-cmp-open>'), `${c.slug}: the action row button jumps to the section`);
    const shown = [...sec.matchAll(/<th scope="col"><div class="who"><a href="\/clients\/([\w-]+)\/">/g)].map(m => m[1]);
    assert.equal(shown[0], c.slug, `${c.slug} comes first`);
    assert.equal(shown.length, 3, c.slug);
    const peers = shown.slice(1).map(s => data.clients.find(o => o.slug === s));
    assert.ok(peers.every(o => o.group === c.group), `${c.slug}: peers of the same type first`);
    assert.ok(!sec.includes(`data-cmp-rm="${c.slug}"`), `${c.slug}: the page's own client cannot be removed`);
    assert.ok(sec.includes(`data-copy="https://mcpclients.dev/clients/${c.slug}/#compare=${shown.join(',')}"`), c.slug);
    // Every check row: a value per client, the right one, and diff rows only where the values differ
    const rows = [...sec.matchAll(/<tr class="(same|diff)"><th scope="row">([\s\S]*?)<\/tr>/g)];
    assert.equal(rows.length, COLUMNS.length + 1, c.slug);
    COLUMNS.forEach(([k], i) => {
      const vals = [...rows[i][2].matchAll(/data-cell="([\w-]+):(\w+)"[^>]*data-v="(\w*)"/g)];
      assert.deepEqual(vals.map(m => m[1]), shown, `${c.slug} ${k}`);
      const want = shown.map(s => String(data.clients.find(o => o.slug === s).cells[k].value));
      if (k !== 'protocol') assert.deepEqual(vals.map(m => m[3]), want, `${c.slug} ${k}`);
      // The source rides on the cell, so the touch popover can offer "Open source" as the matrix does
      for (const s of shown) assert.ok(rows[i][2].includes(`data-cell="${s}:${k}" data-src="${attr(data.clients.find(o => o.slug === s).cells[k].source)}"`), `${c.slug} ${s} ${k}`);
      assert.equal(rows[i][1], new Set(want).size > 1 ? 'diff' : 'same', `${c.slug} ${k}`);
      if (rows[i][1] === 'diff') assert.match(rows[i][2], /<td class="best">/, `${c.slug} ${k}: the best value is lit`);
    });
    assert.ok(sec.includes('<a href="/#matrix">the full matrix</a>'), `${c.slug}: any other client through the matrix`);
  }
  const home = read('index.html');
  assert.ok(!/<select/.test(home), 'the compare dialog has no select');
  assert.match(home, /<dialog class="dlg cmp-dlg" id="compare"[^>]*>[\s\S]*?<div class="picker"><button type="button" class="btn sm picker-btn" aria-expanded="false" aria-controls="dcmp-pop">/);
});

test('data.json carries every client with every cell', () => {
  const json = JSON.parse(read('data.json'));
  assert.equal(json.clients.length, data.clients.length);
  for (const c of json.clients) assert.deepEqual(Object.keys(c.cells).sort(), COLUMNS.map(([k]) => k).sort());
});

test('version.json names the data date and the deployed commit', () => {
  const v = JSON.parse(read('version.json'));
  assert.equal(v.as_of, String(data.as_of));
  assert.equal(v.commit, SHA);
});

test('the badge files the pages embed exist', () => {
  for (const c of data.clients) assert.ok(fs.existsSync(path.join(out, 'badges', `${c.slug}.svg`)), c.slug);
});

// The live filters read these attributes: a wrong one silently hides or shows the wrong client
test('every board card carries the features it supports for the filters', () => {
  const home = read('index.html');
  for (const c of data.clients) {
    const m = home.match(new RegExp(`<div class="card t-${c.tier}" data-client="${c.slug}"[^>]*data-y="([^"]*)" data-p="([^"]*)"`));
    assert.ok(m, c.slug);
    const want = v => COLUMNS.filter(([k]) => k !== 'protocol' && c.cells[k].value === v).map(([k]) => k).join(' ');
    assert.equal(m[1], want('y'), `${c.slug} yes`);
    assert.equal(m[2], want('p'), `${c.slug} partly`);
  }
});

test('the changelog lists the last 30 days near the top, every kind tab, and folds the rest', () => {
  const json = JSON.parse(read('changelog.json'));
  const { recent, older } = splitRecent(changelog({ data }), String(data.as_of));
  assert.equal(json.events.length, recent.length + older.length);
  const cut = recentCutoff(String(data.as_of));
  assert.ok(recent.every(e => e.date > cut && e.date <= String(data.as_of)));
  assert.ok(older.every(e => e.date <= cut));
  for (let i = 1; i < json.events.length; i++) assert.ok(json.events[i - 1].date >= json.events[i].date, 'newest first');
  const home = read('index.html');
  assert.ok(home.indexOf('id="changes"') < home.indexOf('id="board"'), 'changes sit above the board');
  for (const k of ['all', ...KINDS.map(([k]) => k)]) assert.ok(home.includes(`data-cl="${k}"`), k);
  const shown = home.match(/<ol class="cl" id="cl-recent">([\s\S]*?)<\/ol>/)?.[1] ?? '';
  assert.equal((shown.match(/<li /g) || []).length, recent.length);
  if (older.length) assert.match(home, new RegExp(`Show <span class="cl-n">${older.length}</span> older change`));
  assert.match(read('changelog.xml'), /^<\?xml[\s\S]*<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">[\s\S]*<\/feed>\n$/);
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.indexOf('<!-- changes:start -->') < readme.indexOf('<!-- table:start -->'));
});

test('recent changes page by CHANGES_PAGE: rows past it marked, a load more link, a short README table', () => {
  const home = read('index.html');
  const { recent } = splitRecent(changelog({ data }), String(data.as_of));
  assert.match(home, new RegExp(`<section id="changes" class="wrap sec" data-f="all" data-page="${CHANGES_PAGE}">`));
  // Every row ships in the HTML; style.css hides the .over ones until the reader asks for more
  const rows = home.match(/<ol class="cl" id="cl-recent">([\s\S]*?)<\/ol>/)?.[1].match(/<li[^>]*>/g) ?? [];
  assert.deepEqual(rows.map(li => li.includes('class="over"')), recent.map((e, i) => i >= CHANGES_PAGE));
  // Only the home page pages its list: a feature page shows every change
  assert.doesNotMatch(read('features/events/index.html'), /class="over"/);
  assert.equal(home.includes(`<a class="btn sm cl-load" href="#cl-recent"><span class="cl-load-t">Show all</span><span class="n">${recent.length}</span></a>`), recent.length > CHANGES_PAGE);
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const section = readme.slice(readme.indexOf('<!-- changes:start -->'), readme.indexOf('<!-- changes:end -->'));
  assert.equal((section.split('<details>')[0].match(/^\| \d{4}-/gm) || []).length, Math.min(recent.length, CHANGES_PAGE));
});

test('the changelog dates board changes against the live data, with ids that ignore labels', () => {
  const live = structuredClone(data);
  live.as_of = '2099-01-01';
  const [gone, moved, flipped] = live.clients;
  live.clients = live.clients.filter(c => c !== gone);
  live.clients.push({ ...structuredClone(moved), slug: 'newcomer', name: 'Newcomer' });
  moved.tier = moved.tier === 'S' ? 'C' : 'S';
  // A cell with no since date, whose upgrade the recheck itself reports
  const [k] = COLUMNS.find(([k]) => k !== 'protocol' && flipped.cells[k].value !== 'na' && !flipped.cells[k].since) ?? [];
  assert.ok(k, `${flipped.slug} has no undated column left to flip`);
  const was = flipped.cells[k].value;
  flipped.cells[k].value = was === 'y' ? 'n' : 'y';
  const today = changelog({ data: live }).filter(e => e.date === '2099-01-01').map(e => [e.kind, e.key]);
  assert.deepEqual(today.sort(), [
    ['client', 'join:newcomer'],
    ['client', `leave:${gone.slug}`],
    ['support', `recheck:${flipped.slug}:${k}=${was}>${flipped.cells[k].value}`],
    ['tier', `tier:${moved.slug}:${data.clients[1].tier}>${moved.tier}`],
  ].sort());
});

test('an upgrade with a since date shows on its release date, not on the day the board picked it up', () => {
  const live = structuredClone(data);
  live.as_of = '2099-01-01';
  // A cell that is no today and was never supported in a committed snapshot, so the upgrade is its first support
  const history = fs.readdirSync(new URL('../data/history/', import.meta.url)).map(f => JSON.parse(fs.readFileSync(new URL(`../data/history/${f}`, import.meta.url), 'utf8')));
  const never = (slug, k) => history.every(h => !['y', 'p'].includes(h.clients[slug]?.[k]));
  const fresh = ([k]) => k !== 'list_changed' && k !== 'protocol';
  const c = live.clients.find(c => COLUMNS.some(col => fresh(col) && c.cells[col[0]].value === 'n' && never(c.slug, col[0])));
  const [k] = COLUMNS.find(col => fresh(col) && c.cells[col[0]].value === 'n' && never(c.slug, col[0]));
  Object.assign(c.cells[k], { value: 'y', since: { date: '2098-06-01', version: '9.9', source: 'https://example.com/changelog' } });
  const events = changelog({ data: live });
  assert.ok(!events.some(e => e.date === '2099-01-01' && e.key.startsWith(`recheck:${c.slug}:`) && e.key.includes(`${k}=n>y`)));
  assert.ok(events.some(e => e.date === '2098-06-01' && e.key === `ship:${c.slug}:${k}`));
  // A downgrade is a finding of the recheck, so it keeps the check date
  const d = live.clients.find(x => x !== c && COLUMNS.some(([j]) => x.cells[j].value === 'y' && x.cells[j].since));
  const [j] = COLUMNS.find(([j]) => d.cells[j].value === 'y' && d.cells[j].since);
  d.cells[j].value = 'p';
  assert.ok(changelog({ data: live }).some(e => e.date === '2099-01-01' && e.key === `recheck:${d.slug}:${j}=y>p`));
});

test('every matrix row and the README table link the client website', () => {
  const home = read('index.html');
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const c of data.clients.filter(c => c.website)) {
    assert.ok(home.includes(`<a class="ext" ${href(c.website)}`), c.slug);
    assert.ok(readme.includes(`[↗](${c.website})`), c.slug);
  }
  assert.ok(JSON.parse(read('data.json')).clients.every(c => 'website' in c));
});

test('the worker lets other sites fetch the changelog feeds', async () => {
  const { default: worker } = await import('../worker/index.js');
  const ASSETS = { fetch: async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }) };
  for (const f of ['changelog.json', 'changelog.xml', 'features/events/changelog.json', 'features/id_jag/changelog.xml', 'changelog/tier.xml', 'changelog/rubric.json']) {
    const res = await worker.fetch(new Request(`https://x.dev/${f}`), { ASSETS });
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*', f);
  }
});

test('every check card links its proof, which works without JS and opens in the side panel with it', () => {
  for (const c of data.clients) {
    const html = read(`clients/${c.slug}/index.html`);
    assert.ok(html.includes('<dialog class="dlg drawer" id="proof"'), c.slug);
    for (const [k] of COLUMNS) {
      assert.match(html, new RegExp(`<details class="proof" id="proof-${k}"><summary>See the proof</summary><div class="proof-body">`), `${c.slug} ${k}`);
    }
  }
});

test('the hero links every feature with its count and lists every client once, and the title names Skills', () => {
  const html = read('index.html');
  assert.match(html, /<title>[^<]*Skills[^<]*<\/title>/);
  const hero = html.slice(html.indexOf('<div class="ask">'), html.indexOf('<section id="changes"'));
  const slugs = v => data.clients.filter(c => c.cells[FEATURE_IDS[0]].value === v).map(c => c.slug).sort();
  for (const k of FEATURE_IDS) {
    const yes = data.clients.filter(c => c.cells[k].value === 'y').length;
    assert.match(hero, new RegExp(`<a href="/features/${k}/" data-ask="${k}"[^>]*>.*?<b>${yes}</b></a>`), k);
  }
  const listed = part => [...part.matchAll(/<a class="(\w+)" href="\/clients\/([^/]+)\/" data-c="\2"/g)];
  const [supports, notYet, notApplicable] = hero.split(/<ul data-v="(?:n|na)">/);
  for (const v of ['y', 'p']) assert.deepEqual(listed(supports).filter(m => m[1] === v).map(m => m[2]).sort(), slugs(v), v);
  assert.deepEqual(listed(notYet).map(m => m[2]).sort(), slugs('n'));
  assert.deepEqual(listed(notApplicable).map(m => m[2]).sort(), slugs('na'), 'MCP Apps does not apply to a terminal CLI, so it is not Not yet');
  assert.equal(listed(hero).length, data.clients.length);
  assert.match(hero, new RegExp(`<p class="ask-n"><b>${slugs('y').length}</b>`));
});

test('every feature column gets a page that lists every client, with its source, a Markdown copy and its own feeds', () => {
  assert.ok(!fs.existsSync(path.join(out, 'features/protocol')), 'the spec version has no feature page');
  for (const k of FEATURE_IDS) {
    const html = read(`features/${k}/index.html`);
    for (const c of data.clients) {
      assert.ok(html.includes(`href="/clients/${c.slug}/"`), `${k} ${c.slug}`);
      assert.ok(html.includes(href(c.cells[k].source)), `${k} ${c.slug} source`);
    }
    assert.ok(html.includes(`<link rel="canonical" href="https://mcpclients.dev/features/${k}/">`), k);
    assert.ok(html.includes(`<link rel="alternate" type="application/atom+xml" href="/features/${k}/changelog.xml"`), k);
    assert.ok(html.includes(`href="/features/${k}/changelog.json"`), k);
    assert.ok(read(`features/${k}/index.md`).startsWith('---\ntitle: '), k);
    assert.match(read(`features/${k}/changelog.xml`), new RegExp(`^<\\?xml[\\s\\S]*<link rel="self" href="https://mcpclients.dev/features/${k}/changelog.xml"/>[\\s\\S]*</feed>\\n$`), k);
    assert.equal(JSON.parse(read(`features/${k}/changelog.json`)).feature, k);
    assert.ok(read('sitemap.xml').includes(`/features/${k}/</loc>`), k);
    assert.ok(read('sitemap.md').includes(`/features/${k}/index.md`), k);
    assert.ok(read('llms.txt').includes(`/features/${k}/changelog.xml`), k);
  }
});

test('the build reports the number of HTML pages it wrote', () => {
  const html = fs.readdirSync(out, { recursive: true }).filter(f => f.endsWith('.html'));
  assert.equal(built.pages, html.length);
});

test('a feature page shows adoption over time, early and late adopters and its recent changes', () => {
  for (const k of FEATURE_IDS) {
    const html = read(`features/${k}/index.html`);
    const dated = data.clients.filter(c => ['y', 'p'].includes(c.cells[k].value) && c.cells[k].since);
    // One point per dated release, each linking its client; Live tool lists has no dated releases and no chart
    assert.equal((html.match(/<a class="tl-pt" href="\/clients\//g) || []).length, dated.length, k);
    assert.equal(html.includes('id="adoption"'), dated.length > 0, k);
    assert.match(html, /<dl class="fstats"><div><dt>Adoption<\/dt><dd><b>\d+%<\/b> fully/, k);
    const order = html.slice(html.indexOf('id="early-and-late"'), html.indexOf('id="history"'));
    for (const c of data.clients.filter(c => c.cells[k].value !== 'na')) assert.equal(order.split(`href="/clients/${c.slug}/"`).length - 1, 1, `${k} ${c.slug}`);
    assert.ok(html.indexOf('id="history"') < html.indexOf('id="yes"'), `${k}: recent changes come before the full list`);
  }
});

test('the days after the spec take the median, averaging the two middle values of an even count', () => {
  assert.equal(median([364, 15, 328, 161]), 245);
  assert.equal(median([3, 1, 2]), 2);
});

test('a feature milestone joins that feature\'s changes and its chart', () => {
  const tasks = data.features.find(f => f.id === 'tasks');
  assert.ok(tasks.milestones?.length, 'the Tasks extension move is a milestone');
  const own = forFeature(changelog({ data }), 'tasks');
  for (const m of tasks.milestones) assert.ok(own.some(e => e.kind === 'spec' && e.date === String(m.date) && e.text === m.event), m.event);
  assert.equal((read('features/tasks/index.html').match(/<g class="tl-spec"/g) || []).length, 1 + tasks.milestones.length);
});

test('a feature page\'s Markdown copy carries its adoption numbers and the order clients shipped it', () => {
  for (const k of FEATURE_IDS) {
    const md = read(`features/${k}/index.md`), html = read(`features/${k}/index.html`);
    const dated = data.clients.filter(c => ['y', 'p'].includes(c.cells[k].value) && c.cells[k].since);
    assert.ok(md.includes(`- Adoption: ${html.match(/<dt>Adoption<\/dt><dd><b>(\d+%)/)[1]} fully`), k);
    const at = md.indexOf('## In the order they shipped');
    if (!dated.length) assert.equal(at, -1, k);
    else assert.equal((md.slice(at, md.indexOf('\n## ', at + 1)).match(/^\d+\. \[/gm) || []).length, dated.length, k);
  }
});

// The real data with one change, so each case shows the one error it adds
function dataErrors(change) {
  const { data: fresh, bugs } = load();
  const d = structuredClone(fresh);
  for (const c of d.clients) { c.file = `${c.slug}.yaml`; delete c.slug; delete c.overdue; delete c.fix; }
  change(d);
  try { validate(d, bugs); return []; } catch (e) { return e.message.split('\n').slice(1).map(l => l.trim()); }
}

const milestoneErrors = change => dataErrors(d => change(d.features.find(f => f.id === 'tasks')));

test('a client name is one line of plain text', () => {
  const { data: fresh } = load();
  const c0 = fresh.clients[0];
  assert.match(dataErrors(d => { d.clients[0].name = `${c0.name}\n\n## Forged`; }).join(), /name is one line of plain text/);
});

test('the Markdown adoption list escapes release versions and encodes source links', () => {
  const d = structuredClone(data), c = d.clients.find(x => x.cells.apps.since);
  Object.assign(c.cells.apps.since, { version: '1.0 [x](https://evil.example/)', source: 'https://example.org/<img/src=x/onerror=alert(1)> (y)' });
  const md = adoptionMarkdown(d, d.features.find(f => f.id === 'apps')).join('\n');
  assert.ok(!md.includes('<img'), 'raw HTML in a source is percent-encoded');
  assert.ok(md.includes('in 1.0 \\[x\\](https://evil.example/)'), 'brackets in a version are escaped');
  assert.ok(md.includes('([source](https://example.org/%3Cimg/src=x/onerror=alert%281%29%3E%20%28y%29))'));
});

test('feature milestones are one line of text each, dated after spec_date and the milestone before', () => {
  assert.deepEqual(milestoneErrors(() => {}), []);
  const m = { date: '2026-08-01', event: 'A later move', source: 'https://modelcontextprotocol.io/' };
  for (const event of [123, true, ['x'], '   ']) assert.match(milestoneErrors(f => f.milestones.push({ ...m, event })).join(), /event is one line of plain text/, String(event));
  assert.match(milestoneErrors(f => { f.milestones = [{ ...m, date: String(f.spec_date) }]; }).join(), /must come after spec_date/);
  assert.match(milestoneErrors(f => { f.milestones = [{ ...m, date: '2020-01-01' }]; }).join(), /must come after spec_date/);
  assert.match(milestoneErrors(f => { f.milestones.push({ ...m, date: String(f.milestones[0].date) }); }).join(), /after the milestone before it/);
  assert.deepEqual(milestoneErrors(f => f.milestones.push(m)), []);
});

test('/features/ links every feature page, and every page reaches it from the nav', () => {
  const index = read('features/index.html');
  for (const k of FEATURE_IDS) assert.ok(index.includes(`<a class="fx" href="/features/${k}/">`), k);
  assert.ok(!index.includes('href="/features/protocol/"'), 'the spec version has no feature page');
  assert.ok(index.includes('<link rel="canonical" href="https://mcpclients.dev/features/">'));
  assert.ok(read('features/index.md').startsWith('---\ntitle: '));
  for (const p of pages.filter(p => p !== '404.html')) assert.ok(read(p).includes('<nav aria-label="Main"><a href="/#board">Tiers</a><a href="/#matrix">Matrix</a><a href="/features/">Features</a>'), p);
  for (const k of FEATURE_IDS) assert.ok(read(`features/${k}/index.html`).includes('<span>/</span><a href="/features/">Features</a><span>/</span>'), k);
  assert.ok(read('sitemap.xml').includes('<loc>https://mcpclients.dev/features/</loc>'));
  assert.ok(read('sitemap.md').includes('https://mcpclients.dev/features/index.md'));
  assert.ok(read('llms.txt').includes('https://mcpclients.dev/features/index.md'));
});

test('the Events page lists ChatGPT, Hermes Agent and OpenClaw as Partial and nobody as Yes', () => {
  const html = read('features/events/index.html');
  const group = id => html.match(new RegExp(`<section class="fgroup" id="${id}">([\\s\\S]*?)</section>`))?.[1] ?? '';
  const slugs = id => [...group(id).matchAll(/<article class="fcell" id="([^"]+)"/g)].map(m => m[1]).sort();
  const want = v => data.clients.filter(c => c.cells.events.value === v).map(c => c.slug).sort();
  assert.deepEqual(slugs('yes'), want('y'));
  assert.deepEqual(slugs('partial'), want('p'));
  assert.deepEqual(slugs('no'), want('n'));
  for (const s of ['chatgpt', 'hermes-agent', 'openclaw']) assert.ok(slugs('partial').includes(s), s);
  const y = want('y').length, p = want('p').length, n = want('n').length;
  assert.match(html, new RegExp(`<p class="gl-count" id="glance-hd"><span class="v-y"><b>${y}</b> full</span>.*?<span class="v-p"><b>${p}</b> partial</span>.*?<span class="v-n"><b>${n}</b> not yet</span></p>`));
});

test('a feature page opens with every logo grouped by value, each linking to its card', () => {
  for (const k of FEATURE_IDS) {
    const html = read(`features/${k}/index.html`);
    const glance = html.match(/<section class="glance"[\s\S]*?<\/section>/)?.[0] ?? '';
    for (const c of data.clients) {
      assert.ok(glance.includes(`href="#${c.slug}"`), `${k} ${c.slug} in the summary`);
      assert.ok(html.includes(`<article class="fcell" id="${c.slug}" data-v="${c.cells[k].value}">`), `${k} ${c.slug} card`);
    }
    assert.equal((glance.match(/<img src="\/assets\/logos\//g) || []).length, data.clients.length, k);
  }
});

test('a feature card leads with a plain sentence and keeps the evidence and sources in a closed disclosure', () => {
  const html = read('features/events/index.html');
  const card = slug => html.match(new RegExp(`<article class="fcell" id="${slug}"[\\s\\S]*?</article>`))?.[0] ?? '';
  for (const c of data.clients) {
    const cell = c.cells.events, a = card(c.slug);
    const sum = a.match(/<p class="fc-sum">([^<]*)<\/p>/)?.[1];
    assert.ok(sum, c.slug);
    if (cell.summary) assert.equal(sum, cell.summary.replace(/&/g, '&amp;'), c.slug);
    else if (cell.value === 'n' && FROM[cell.method]) assert.equal(sum, `No support found in ${FROM[cell.method]}.`, c.slug);
    assert.doesNotMatch(sum, /`|\*\*/, `${c.slug}: the sentence is plain text`);
    assert.match(a, /<details class="fc-ev"><summary>Evidence<\/summary>/, c.slug);
    assert.doesNotMatch(a, /<details class="fc-ev" open/, c.slug);
    assert.ok(a.includes('<p class="fc-src-h">Sources</p>') && a.includes(href(cell.source)), c.slug);
    assert.ok(a.includes(`Checked ${formatDate(cell.checked)}`), c.slug);
  }
  assert.ok(card('chatgpt').includes('<span class="pill v-p">Partial</span>'));
  assert.ok(card('opencode').includes('<span class="pill v-y">Full</span>'));
  assert.ok(card('codex').includes('<span class="pill v-n">No support</span>'));
  const chatgpt = data.clients.find(c => c.slug === 'chatgpt').cells.events.summary;
  assert.equal(JSON.parse(read('data.json')).clients.find(c => c.slug === 'chatgpt').cells.events.summary, chatgpt);
  assert.match(read('clients/chatgpt/index.html'), new RegExp(`<p class="ck-lead">${chatgpt}</p>`), 'client page cards lead with the summary too');
});

// More than one sentence: a sentence end followed by more text, once abbreviations and initials are set aside
const sentences = s => s.replace(/(?:^|[\s(])(?:e\.g|i\.e|vs|etc|cf|[A-Za-z])\./g, ' x').split(/[.!?]["')]?\s+(?=\S)/).length;

test('every card without a summary leads with one plain sentence from its evidence', () => {
  // an issue is usually a bug report, not an absence, so it has no absence wording
  assert.ok(!('issue' in FROM));
  for (const m of METHODS) if (m !== 'issue') assert.ok(FROM[m], `${m} needs an absence wording in FROM`);
  let fallbacks = 0, issues = 0;
  for (const k of FEATURE_IDS) {
    const html = read(`features/${k}/index.html`);
    for (const c of data.clients) {
      const cell = c.cells[k];
      const sum = html.match(new RegExp(`<article class="fcell" id="${c.slug}"[^>]*>[\\s\\S]*?<p class="fc-sum">([^<]*)</p>`))?.[1] ?? '';
      assert.ok(sum && !sum.includes('undefined'), `${k} ${c.slug}`);
      if (cell.summary || (cell.value === 'n' && FROM[cell.method])) continue;
      fallbacks++;
      if (cell.value === 'n') { issues++; assert.ok(!sum.startsWith('No support found'), `${k} ${c.slug}: an issue leads with its evidence`); }
      assert.match(sum, /[.!?]["')]?$/, `${k} ${c.slug}: ends a sentence`);
      assert.equal(sentences(sum), 1, `${k} ${c.slug}: one sentence only: ${sum}`);
    }
  }
  assert.ok(fallbacks > 50 && issues > 0, `${fallbacks} fallback cards, ${issues} from issues`);
});

test('client page cards lead with the same one sentence', () => {
  for (const c of data.clients) {
    const leads = [...read(`clients/${c.slug}/index.html`).matchAll(/<p class="ck-lead">([^<]*)<\/p>/g)].map(m => m[1]);
    assert.equal(leads.length, COLUMNS.length, c.slug);
    for (const l of leads) assert.equal(sentences(l), 1, `${c.slug}: ${l}`);
  }
});

test('the first sentence ends at a real sentence end, whatever starts the next one', () => {
  assert.equal(firstSentence('Open issue (last updated 2026-11-23). v0.29.6 declares no capability.'), 'Open issue (last updated 2026-11-23).');
  assert.equal(firstSentence('It works. mcp-client.ts has the code.'), 'It works.');
  assert.equal(firstSentence('Supports roots via the SDK, e.g. Claude Desktop passes them. More.'), 'Supports roots via the SDK, e.g. Claude Desktop passes them.');
  assert.equal(firstSentence('Built by J. Smith in v2.3.0 for the CLI.'), 'Built by J. Smith in v2.3.0 for the CLI.');
  assert.equal(firstSentence('One sentence only'), 'One sentence only');
});

test('the feature cards keep the scroll offset and width the page sets once', () => {
  // html sets scroll-padding-top for the sticky header; a scroll-margin here would add to it, and a max-width
  // on .glance would undo its negative margins on small screens
  const css = read('style.css');
  for (const sel of ['.fgroup', '.fcell', '.glance']) for (const rule of css.matchAll(new RegExp(`(?:^|\\})\\${sel}\\{([^}]*)\\}`, 'gm'))) assert.doesNotMatch(rule[1], sel === '.glance' ? /max-width/ : /scroll-margin/, sel);
});

test('the summary says nobody fully supports a feature when no client does', () => {
  const cells = v => Object.fromEntries(COLUMNS.map(([k]) => [k, { value: k === 'events' ? v : 'n' }]));
  const html = glance({ clients: [{ slug: 'a', name: 'A', tier: 'B', logo: 'a.svg', cells: cells('p') }, { slug: 'b', name: 'B', tier: 'C', logo: 'b.svg', cells: cells('n') }] }, 'events');
  assert.ok(html.includes('<span class="v-y"><b>0</b> full</span>'));
  assert.match(html, /<div class="gl-col v-y">[\s\S]*?<p class="gl-none">None yet<\/p>/);
  assert.ok(html.includes('href="#a"') && html.includes('href="#b"'));
});

test('a cell summary is plain text, so Markdown or a dash in it fails the data check', () => {
  const cell = summary => ({ value: 'p', summary, summary_for: 'p' });
  for (const bad of ['Uses `events/list` only.', 'Webhook **only**.', 'See [docs](https://example.com).', 'Webhooks \u2014 only.', 'Two\nlines.', ' ', 'a'.repeat(161)]) assert.equal(summaryErrors('events', cell(bad)).length, 1, JSON.stringify(bad));
  assert.equal(summaryErrors('protocol', { value: '2026-07-28', summary: 'Speaks the current spec.', summary_for: '2026-07-28' }).length, 1);
  assert.deepEqual(summaryErrors('events', cell("Receives events by webhook only; codex_apps isn't affected.")), []);
});

test('a summary written for another value fails the data check, so a recheck cannot leave it stale', () => {
  // Codex ships events for user servers: the refresh sets y but keeps the sentence written for n
  const stale = { value: 'y', summary: 'Only the built-in hosted apps server gets events; MCP servers you add do not.', summary_for: 'n' };
  assert.match(summaryErrors('events', stale).join(), /written for n but the value is now y/);
  assert.match(summaryErrors('events', { value: 'p', summary: 'Receives events by webhook only.' }).join(), /needs summary_for/);
  assert.match(summaryErrors('events', { value: 'p', summary_for: 'p' }).join(), /without a summary/);
  assert.deepEqual(summaryErrors('events', { value: 'n' }), []);
  // only the value's own string matches: YAML can hand over a list or an object whose toString throws
  const loop = {}; loop.self = loop;
  assert.equal(summaryErrors('events', { value: { toString: 7 }, summary: 'Receives events.' }).length, 1, 'an invalid value is reported, not thrown');
  for (const [name, odd] of [['list', ['y']], ['throwing toString', { toString: 7 }], ['null', null], ['circular', loop]]) assert.equal(summaryErrors('events', { value: 'y', summary: 'Receives events.', summary_for: odd }).length, 1, name);
  // and every summary in data/ matches the value it sits next to today
  for (const c of data.clients) for (const [k] of COLUMNS) if (c.cells[k].summary) assert.equal(String(c.cells[k].summary_for), String(c.cells[k].value), `${c.slug} ${k}`);
});

test('a feature feed carries only the events about that feature', () => {
  const events = changelog({ data });
  for (const k of FEATURE_IDS) {
    const own = forFeature(events, k);
    for (const e of own) {
      const ok = e.key === `feature:${k}` || e.key.startsWith(`feature:${k}:`) || e.key === `ship:${e.client?.slug}:${k}` || (e.key.startsWith('recheck:') && e.key.split(':').slice(2).join(':').split(',').some(p => p.startsWith(`${k}=`)));
      assert.ok(ok, `${k}: ${e.key}`);
    }
    // A recheck's key also names a column told by its ship event instead, so count by the changes it shows
    const expected = events.filter(e => e.key === `feature:${k}` || e.key.startsWith(`feature:${k}:`) || e.key.endsWith(`:${k}`) && e.key.startsWith('ship:') || e.changes?.some(([c]) => c === k));
    assert.equal(own.length, expected.length, k);
    assert.equal(JSON.parse(read(`features/${k}/changelog.json`)).events.length, own.length, k);
    assert.equal((read(`features/${k}/changelog.xml`).match(/<entry>/g) || []).length, Math.min(own.length, 100), k);
  }
  const titles = JSON.parse(read('features/events/changelog.json')).events.map(e => e.title);
  assert.ok(titles.length && titles.every(t => /Events/.test(t)), titles.join('; '));
});

test('a recheck that moved several columns shows only the one feature in that feature feed', () => {
  const live = structuredClone(data);
  live.as_of = '2099-01-01';
  const c = live.clients.find(c => ['events', 'tasks'].every(k => c.cells[k].value !== 'na'));
  for (const k of ['events', 'tasks']) c.cells[k].value = c.cells[k].value === 'y' ? 'n' : 'y';
  const events = changelog({ data: live });
  const both = events.find(e => e.date === '2099-01-01' && e.key.startsWith(`recheck:${c.slug}:`));
  assert.match(both.text, /Tasks .*Events|Events .*Tasks/);
  const own = forFeature(events, 'events').find(e => e.key === both.key);
  assert.match(own.text, /^rechecked: Events \w+ → \w+$/);
  assert.equal(forFeature(events, 'tasks').find(e => e.key === both.key).text.includes('Events'), false);
});

test('S tier needs S_SHARE of the feature columns on the current spec or one behind', () => {
  // yes counts whole points; half adds one partial cell
  const client = (yes, protocol, half = false) => ({
    fix: { kind: 'none' },
    cells: { protocol: { value: protocol }, ...Object.fromEntries(SCORED.map((k, i) => [k, { value: i < yes ? 'y' : half && i === yes ? 'p' : 'n' }])) },
  });
  const bar = Math.ceil(S_SHARE * SCORED.length);
  const [current, behind, older] = data.spec_versions;
  assert.equal(rubricTier(client(bar, current), data.spec_versions), 'S');
  assert.equal(rubricTier(client(bar, behind), data.spec_versions), 'S');
  assert.equal(rubricTier(client(bar - 1, current), data.spec_versions), 'A');
  // a half point can carry a client over the line when the share is not a whole number of columns
  assert.equal(rubricTier(client(bar - 1, current, true), data.spec_versions), bar - 0.5 >= S_SHARE * SCORED.length ? 'S' : 'A');
  assert.equal(rubricTier(client(bar, older), data.spec_versions), 'A');
});

test('every client page says which rubric rule placed it, and asks why in its FAQ', () => {
  for (const c of data.clients) {
    const page = read(`clients/${c.slug}/index.html`);
    assert.match(page, new RegExp(`<strong>Why ${c.tier} tier:</strong> \\w`), c.name);
    const faq = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find(n => n['@type'] === 'FAQPage');
    assert.equal(faq.mainEntity[0].name, `Why is ${c.name} in ${c.tier} tier?`);
    assert.ok(page.includes('<section id="faq"'), `${c.name}: the FAQ is visible`);
  }
  assert.match(read('index.html'), /How are the tiers calculated\?/);
});

test('rubric names the rule that set the tier', () => {
  const client = (yes, protocol, fix = { kind: 'none' }, extra = {}) => ({
    fix, ...extra,
    cells: { protocol: { value: protocol }, ...Object.fromEntries(SCORED.map((k, i) => [k, { value: i < yes ? 'y' : 'n' }])) },
  });
  const [current, , older] = data.spec_versions;
  const low = { kind: 'rate', ratio: 0.1 };
  const cases = [
    [client(8, current, low, { unmaintained: true }), 'inactive', 'D'],
    [client(1, older), 'inactive', 'D'],
    [client(Math.ceil(S_SHARE * SCORED.length), current), 'top', 'S'],
    [client(4, older, low), 'lagging', 'C'],
    [client(4, 'not published'), 'unverified', 'B'],
    [client(4, older), 'solid', 'A'],
    [client(2, current), 'some', 'B'],
    [client(1, current), 'few', 'C'],
  ];
  for (const [c, rule, tier] of cases) assert.deepEqual([rubric(c, data.spec_versions).rule, rubricTier(c, data.spec_versions)], [rule, tier], rule);
});

test('rubricLifts names only changes that really lift a client, and the tier each reaches', () => {
  const client = (yes, protocol, fix = { kind: 'none' }) => ({
    fix, cells: { protocol: { value: protocol }, ...Object.fromEntries(SCORED.map((k, i) => [k, { value: i < yes ? 'y' : 'n' }])) },
  });
  const [current, , older, oldest] = data.spec_versions;
  const low = { kind: 'rate', ratio: 0.149 };
  const lifts = (c) => rubricLifts(rubric(c, data.spec_versions));
  // more points on an older spec with a low fix rate only reach C, so points are not offered
  assert.deepEqual(lifts(client(4, older, low)), [{ change: 'spec', tier: 'A' }, { change: 'fix', tier: 'A' }]);
  // at 2 points on an older spec with a low fix rate, one more point would be C, not A: nothing single lifts it
  assert.deepEqual(lifts(client(2, older, low)), []);
  // a move between two older versions is not a lift; the spec step means one behind or newer
  assert.equal(rubric(client(1, oldest), data.spec_versions).tier, 'D');
  assert.deepEqual(lifts(client(1, oldest)), [{ change: 'score', by: SCORE_STEP, tier: 'C' }, { change: 'spec', tier: 'C' }]);
  // unpublished spec and no tracker stays B however many points it adds; publishing either reaches A
  assert.deepEqual(lifts(client(3, 'not published')), [{ change: 'spec', tier: 'A' }, { change: 'tracker', tier: 'A' }]);
  assert.deepEqual(lifts(client(Math.ceil(S_SHARE * SCORED.length), current)), []);
  // an unmaintained client is D whatever it scores; only being maintained again lifts it, to the tier its inputs give
  const dropped = { ...client(4, current), unmaintained: true };
  assert.deepEqual(lifts(dropped), [{ change: 'maintained', tier: 'A' }]);
});

test('each kind has its own feed, and every tier move says why it moved', () => {
  const all = JSON.parse(read('changelog.json')).events;
  for (const [k] of KINDS) {
    const own = JSON.parse(read(`changelog/${k}.json`)).events;
    assert.ok(own.every(e => e.kind === k), k);
    assert.equal(own.length, all.filter(e => e.kind === k).length, k);
    assert.match(read(`changelog/${k}.xml`), /<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
  }
  const tiers = all.filter(e => e.kind === 'tier');
  assert.ok(tiers.length && tiers.every(e => e.detail.length >= 3), 'every tier move has a reason');
  // goose's 2026-11-27 move came from the rubric, not from its cells
  const goose = tiers.find(e => e.client === 'goose' && e.date === '2026-11-27');
  assert.ok(goose.detail.includes('No feature cell changed.') && goose.detail.some(d => d.startsWith('The rubric changed that day:')), goose.detail.join(' '));
  assert.equal(goose.source, 'https://github.com/StackOneHQ/mcp-clients-scorecard/pull/23');
  assert.ok(all.some(e => e.kind === 'rubric' && e.date === '2026-11-27'));
});

test('every changelog tab hides the other kinds', () => {
  const css = fs.readFileSync(new URL('./site/style.css', import.meta.url), 'utf8');
  for (const [k] of KINDS) assert.ok(css.includes(`#changes[data-f=${k}] .cl li:not([data-kind=${k}])`), k);
});

test('a changelog entry links by id and opens its reason without JS', () => {
  const home = read('index.html');
  const li = home.match(/<li id="e-[0-9a-f]{16}"[^>]*data-kind="tier">[\s\S]*?<\/li>/);
  assert.ok(li, 'a tier entry with an id');
  assert.match(li[0], /<details class="cl-why"><summary>Why<\/summary><p>/);
  assert.match(home, /href="\/changelog\/tier\.xml"/);
});

test('the worker keeps one address per page: https, a trailing slash, and Markdown copies that point at their page', async () => {
  const { default: worker } = await import('../worker/index.js');
  const ASSETS = { fetch: async () => new Response('# x', { headers: { 'Content-Type': 'text/markdown' } }) };
  const http = await worker.fetch(new Request('http://mcpclients.dev/clients/codex/'), { ASSETS });
  assert.equal(http.status, 301);
  assert.equal(http.headers.get('Location'), 'https://mcpclients.dev/clients/codex/');
  // Cloudflare's asset layer answers with 307s both ways; only adding a page's slash becomes a 301
  const slash = { fetch: async r => { const p = new URL(r.url).pathname; return p === '/features/apps' ? new Response(null, { status: 307, headers: { Location: '/features/apps/' } }) : p === '/index/' ? new Response(null, { status: 307, headers: { Location: '/index' } }) : new Response('x') } };
  const bare = await worker.fetch(new Request('https://mcpclients.dev/features/apps'), { ASSETS: slash });
  assert.equal(bare.status, 301);
  assert.equal(bare.headers.get('Location'), 'https://mcpclients.dev/features/apps/');
  assert.equal((await worker.fetch(new Request('https://mcpclients.dev/index/'), { ASSETS: slash })).status, 307, 'a stripped slash is passed through, never looped');
  assert.equal((await worker.fetch(new Request('https://mcpclients.dev/index'), { ASSETS: slash })).status, 200);
  for (const u of ['https://mcpclients.dev/clients/codex.md', 'https://mcpclients.dev/clients/codex/index.md']) {
    const md = await worker.fetch(new Request(u), { ASSETS });
    assert.equal(md.headers.get('Link'), '<https://mcpclients.dev/clients/codex/>; rel="canonical"', u);
  }
  const agent = await worker.fetch(new Request('https://mcpclients.dev/clients/codex/', { headers: { Accept: 'text/markdown' } }), { ASSETS });
  assert.equal(agent.headers.get('Link'), '<https://mcpclients.dev/clients/codex/>; rel="canonical"');
  // Files keep their address
  assert.equal((await worker.fetch(new Request('https://mcpclients.dev/data.json'), { ASSETS })).status, 200);
});

test('pages answer first and carry their real last-checked date', () => {
  const apps = read('features/apps/index.html');
  assert.ok(apps.indexOf('class="fanswer"') < apps.indexOf('class="fdef"'), 'the answer comes before the definition');
  const c = data.clients.find(x => x.slug === 'codex');
  const last = COLUMNS.map(([k]) => String(c.cells[k].checked)).sort().at(-1);
  const page = read('clients/codex/index.html');
  assert.match(page, new RegExp(`<time datetime="${last}">`));
  // A page's modified date also moves with the newest changelog event about it, such as a tier move with no recheck
  const ld = f => JSON.parse(read(f).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find(n => n['@type'] === 'WebPage');
  const events = changelog(load());
  for (const x of data.clients) {
    const want = [COLUMNS.map(([k]) => String(x.cells[k].checked)).sort().at(-1), ...events.filter(e => e.client?.slug === x.slug || e.kind === 'rubric' || (e.kind === 'spec' && !e.feature)).map(e => e.date)].sort().at(-1);
    assert.equal(ld(`clients/${x.slug}/index.html`).dateModified, want, x.slug);
    // Every date signal agrees: Open Graph and the Markdown copy's frontmatter
    assert.match(read(`clients/${x.slug}/index.html`), new RegExp(`og:updated_time" content="${want}"`), x.slug);
    assert.match(read(`clients/${x.slug}/index.md`), new RegExp(`^last_updated: ${want}$`, 'm'), x.slug);
    assert.match(read('sitemap.xml'), new RegExp(`/clients/${x.slug}/</loc><lastmod>${want}</lastmod>`), x.slug);
  }
  // A feature page lists every client with its tier, so tier moves, rubric changes and clients joining or leaving date it too
  const appsWant = [data.clients.map(x => String(x.cells.apps.checked)).sort().at(-1), ...forFeature(events, 'apps').map(e => e.date), ...events.filter(e => ['tier', 'rubric', 'client'].includes(e.kind)).map(e => e.date)].sort().at(-1);
  assert.equal(ld('features/apps/index.html').dateModified, appsWant);
  const home = JSON.parse(read('index.html').match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  const ds = home.find(n => n['@type'] === 'Dataset');
  for (const k of ['measurementTechnique', 'temporalCoverage', 'datePublished', 'citation', 'version']) assert.ok(ds[k], k);
  assert.equal(home.find(n => n['@type'] === 'WebPage').mainEntity['@id'], ds['@id']);
  const llms = read('llms.txt');
  for (const x of data.clients) assert.ok(llms.includes(`(https://mcpclients.dev/clients/${x.slug}/index.md)`), x.slug);
  assert.match(llms, /## Optional/);
});

test('the adoption timeline places every dated release, each a link to its client with a hover label', () => {
  const home = read('index.html');
  const sec = home.slice(home.indexOf('<section id="adoption"'), home.indexOf('</section>', home.indexOf('<section id="adoption"')));
  const tl = sec.match(/<div class="tl" data-scrolly data-days="(\d+)"/);
  assert.ok(tl, 'the timeline is on the home page');
  const days = Number(tl[1]);
  const chartA = sec.slice(sec.indexOf('class="tl-a"'), sec.indexOf('class="tl-h"'));
  const pts = [...chartA.matchAll(/<a class="tl-pt" href="\/clients\/([\w-]+)\/" data-f="(\w+)" data-t="(\d+)" data-tip="[^"]+" data-logo="[^"]+" data-card="[^"]+"><title>([^<]+)<\/title>/g)];
  const dated = data.clients.flatMap(c => COLUMNS.filter(([k]) => k !== 'protocol' && k !== 'list_changed' && ['y', 'p'].includes(c.cells[k].value) && c.cells[k].since).map(([k]) => `${c.slug}:${k}`));
  assert.equal(pts.length, dated.length);
  assert.deepEqual(new Set(pts.map(m => `${m[1]}:${m[2]}`)), new Set(dated));
  for (const [, slug, , t, title] of pts) {
    assert.ok(fs.existsSync(path.join(out, 'clients', slug, 'index.html')), slug);
    assert.ok(Number(t) >= 0 && Number(t) <= days, `${slug} ${t}`);
    assert.match(title, /shipped .+, \d{1,2} \w{3,4} \d{4}$/);
  }
  // Each client row in the second chart carries the same releases
  assert.equal([...sec.slice(sec.indexOf('class="tl-b"')).matchAll(/class="tl-pt"/g)].length, dated.length);
});

test('client by client marks each release with its feature icon, named in full, and no two icons in a row overlap', () => {
  const home = read('index.html');
  const sec = home.slice(home.indexOf('<section id="adoption"'), home.indexOf('</section>', home.indexOf('<section id="adoption"')));
  const chartB = sec.slice(sec.indexOf('class="tl-b"'));
  const gap = Number(chartB.match(/<svg class="tl-svg"[^>]* data-gap="(\d+)"/)[1]);
  // A badge's painted width: its radius plus half its stroke, at the largest scale style.css draws it (phones), hover included
  const css = read('style.css');
  const stroke = Number(css.match(/\.tl-b \.tl-badge circle\{stroke-width:([\d.]+)\}/)[1]);
  const scale = Math.max(1, ...[...css.matchAll(/\.tl-b \.tl-badge\{scale:([\d.]+)\}/g)].map(m => Number(m[1])));
  const hover = css.match(/\.tl-b \.tl-pt:hover circle[^{]*\{r:(\d+)/);
  const label = Object.fromEntries(COLUMNS);
  const unesc = v => v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const rows = chartB.split('<g class="tl-row">').slice(1);
  assert.ok(rows.length > 0);
  for (const row of rows) {
    const name = unesc(row.match(/<text class="tl-name"[^>]*>([^<]+)<\/text>/)[1]);
    const marks = [...row.matchAll(/<a class="tl-pt" href="[^"]+" data-f="(\w+)" data-t="\d+" data-x="([\d.]+)"[^>]*><title>([^<]+)<\/title><g class="tl-badge(?: part)?"[^>]*><circle cx="([\d.]+)" cy="[\d.]+" r="(\d+)"[^>]*\/><use href="#fi-(\w+)"/g)];
    assert.equal(marks.length, (row.match(/class="tl-pt"/g) || []).length, `${name}: every mark is a feature badge`);
    for (const [, f, x, title, cx, r, icon] of marks) {
      assert.equal(icon, f, `${name} ${f} is drawn with its own icon`);
      assert.equal(Number(x), Number(cx), `${name} ${f} tells app.js where the server put it`);
      const painted = 2 * (Math.max(Number(r), Number(hover?.[1] ?? r)) + stroke / 2) * scale;
      assert.ok(painted <= gap + 1e-9, `a ${painted} wide badge fits the ${gap} spacing`);
      const t = unesc(title);
      assert.ok(t.startsWith(`${name} shipped ${label[f]}`), t);
      assert.match(t, /, \d{1,2} \w{3,4} \d{4}$/);
    }
    const xs = marks.map(m => Number(m[4])).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= gap - 0.2, `${name}: icons at ${xs[i - 1]} and ${xs[i]} overlap`);
  }
});

test('the timeline offers periods inside its range, and the home charts tick every month for app.js to space', () => {
  const home = read('index.html');
  const sec = home.slice(home.indexOf('<section id="adoption"'), home.indexOf('</section>', home.indexOf('<section id="adoption"')));
  const [, days, start] = sec.match(/<div class="tl" data-scrolly data-days="(\d+)" data-start="([\d-]+)"/);
  const btns = [...sec.matchAll(/<button type="button" data-from="([\d-]*)" aria-pressed="(true|false)">([^<]+)<\/button>/g)];
  assert.match(sec, /<div class="tl-zoom" role="group" aria-label="Period shown">/);
  assert.ok(btns.length >= 2, 'All and at least one shorter period');
  assert.deepEqual(btns[0].slice(1), ['', 'true', 'All']);
  const froms = btns.slice(1).map(([, from, pressed]) => {
    assert.equal(pressed, 'false');
    assert.match(from, /^\d{4}-(0[1-9]|1[0-2])$/);
    return from;
  });
  assert.deepEqual(froms, [...new Set(froms)].sort(), 'periods narrow from left to right');
  for (const from of froms) {
    const d = (Date.parse(`${from}-01`) - Date.parse(start)) / 864e5;
    assert.ok(d > 0 && d < Number(days) - 14, `${from} is inside the timeline`);
  }
  const ticks = [...sec.matchAll(/<g class="tl-tk( tl-off)?" data-t="(\d+)">/g)];
  assert.ok(ticks.length && ticks.every(m => Number(m[2]) <= Number(days)));
  assert.ok(ticks.some(m => !m[1]), 'without JS the full range keeps its ticks');
});

test('a spec feature is due DUE_MONTHS after its spec_date, and each one a client lacks costs OVERDUE_PENALTY', () => {
  assert.equal(addMonths('2027-03-10', 2), '2027-05-10');
  assert.equal(addMonths('2027-07-31', 2), '2027-09-30');
  assert.equal(addMonths('2027-12-31', 2), '2028-02-29');
  assert.equal(addMonths('2026-11-19', 2), '2027-01-19');
  const due = (spec_date, asOf) => dueColumns(asOf, [{ id: 'x', spec_date }]);
  assert.deepEqual(due('2027-07-31', '2027-09-29'), []);
  assert.deepEqual(due('2027-07-31', '2027-09-30'), ['x']);
  assert.ok(DUE_MONTHS === 2, 'the literal dates above assume two months');
  assert.deepEqual(dueColumns('2100-01-01', [{ id: 'x', spec_date: '2027-01-01', spec_event: 'X published as a draft' }]), []);
  const all = dueColumns('2100-01-01');
  for (const f of data.features) {
    if (f.id === 'protocol' || f.kind === 'harness') assert.ok(!all.includes(f.id), f.id);
    else assert.ok(all.includes(f.id), f.id);
  }
  assert.ok(OVERDUE_SINCE > '2026-01-01');
  assert.deepEqual(dueColumns('2026-01-01'), []);
  const cells = v => Object.fromEntries(SCORED.map(k => [k, { value: v }]));
  assert.equal(featureScore({ cells: cells('y'), overdue: [] }), SCORED.length);
  assert.equal(featureScore({ cells: cells('n'), overdue: [] }), 0);
  assert.equal(featureScore({ cells: { ...cells('n'), [SCORED[0]]: { value: 'y' } }, overdue: SCORED.slice(1, 3) }), 1 - 2 * OVERDUE_PENALTY);
  assert.equal(featureScore({ cells: cells('n'), overdue: SCORED }), 0);
  assert.ok(S_POINTS >= S_SHARE * SCORED.length && S_POINTS - SCORE_STEP < S_SHARE * SCORED.length);
});

test('load marks each client with the due spec columns it lacks', () => {
  const due = dueColumns(data.as_of);
  for (const c of data.clients) assert.deepEqual(c.overdue, due.filter(k => c.cells[k].value === 'n'), c.name);
});

test('the timeline announces the latest releases, newest first, and every point carries its card for app.js', () => {
  const home = read('index.html');
  const sec = home.slice(home.indexOf('<section id="adoption"'), home.indexOf('</section>', home.indexOf('<section id="adoption"')));
  assert.match(sec, /<button type="button" class="tl-play" aria-pressed="false">/);
  const news = sec.slice(sec.indexOf('<ol class="tl-news"'), sec.indexOf('</ol>', sec.indexOf('<ol class="tl-news"')));
  const notes = [...news.matchAll(/<small>(?:[^<]* · )?(\d{1,2} \w{3,4} \d{4})<\/small>/g)].map(m => Date.parse(m[1]));
  assert.equal(notes.length, 4);
  assert.deepEqual(notes, [...notes].sort((a, b) => b - a));
  const unesc = v => v.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
  const cards = [...sec.slice(sec.indexOf('class="tl-a"'), sec.indexOf('class="tl-h"')).matchAll(/data-card="([^"]+)"/g)].map(m => JSON.parse(unesc(m[1])));
  assert.ok(cards.length > 4);
  for (const c of cards) {
    assert.ok(c.who && c.what && c.f && c.note, JSON.stringify(c));
    assert.ok(!c.logo || fs.existsSync(path.join(out, 'assets', 'logos', c.logo)), c.logo);
  }
});

test('each client page with a dated release gets its own step chart: one step per dated release, one icon per feature it shipped', () => {
  const lanes = COLUMNS.filter(([k]) => k !== 'protocol' && k !== 'list_changed').map(([k]) => k);
  for (const c of data.clients) {
    const html = read(path.join('clients', c.slug, 'index.html'));
    const dated = lanes.filter(k => ['y', 'p'].includes(c.cells[k].value) && c.cells[k].since);
    const sec = html.includes('<section id="timeline"') ? html.slice(html.indexOf('<section id="timeline"'), html.indexOf('</section>', html.indexOf('<section id="timeline"'))) : '';
    if (!dated.length) { assert.equal(sec, '', `${c.slug} has no dated release, so no timeline`); continue; }
    assert.ok(sec, c.slug);
    assert.ok(!/data-scrolly/.test(sec), 'only the home page replays on scroll');
    assert.match(sec, /<button type="button" class="tl-play"/);
    assert.match(sec, /<svg class="tl-svg tl-steps" viewBox="[\d ]+" role="group" aria-label="[^"]+"/, c.slug);
    // A release is one version on one day, so features shipped together share a step
    const releases = new Set(dated.map(k => `${c.cells[k].since.date}@${c.cells[k].since.version ?? ''}`));
    assert.equal([...sec.matchAll(/<g class="tl-step" data-t="\d+">/g)].length, releases.size, c.slug);
    const marks = [...sec.matchAll(/<a class="tl-pt" href="\/features\/(\w+)\/" data-f="\w+" data-t="\d+" data-w="(1|0\.5)"[^>]*><title>[^<]+<\/title><g class="tl-badge(?: part)?"[^>]*><circle [^>]+\/><use href="#fi-(\w+)"/g)];
    assert.deepEqual(marks.map(m => m[1]).sort(), [...dated].sort(), c.slug);
    for (const [, k, w, icon] of marks) {
      assert.equal(icon, k, `${c.slug} ${k} is marked with its own icon`);
      assert.equal(Number(w), c.cells[k].value === 'p' ? 0.5 : 1, `${c.slug} ${k} counts as the rubric does`);
    }
    // Badges never cover each other, even for two half steps in one release
    const centers = [...sec.matchAll(/<g class="tl-badge(?: part)?"[^>]*><circle cx="([\d.]+)" cy="([\d.]+)" r="(\d+)"/g)].map(m => m.slice(1).map(Number));
    for (const [i, [x, y, r]] of centers.entries()) for (const [x2, y2] of centers.slice(0, i)) assert.ok(Math.hypot(x - x2, y - y2) >= 2 * r, `${c.slug}: badges at ${x},${y} and ${x2},${y2} overlap`);
    // The line ends on today's count of supported features and the tier
    const total = SCORED.reduce((s, k) => s + ({ y: 1, p: 0.5 }[c.cells[k].value] || 0), 0);
    assert.match(sec, new RegExp(`<text class="tl-sum"[^>]*>${String(total).replace('.', '\\.')}</text>`), c.slug);
    assert.match(sec, new RegExp(`<g class="tl-tierbox t-${c.tier}">`), c.slug);
    // and on the score the tier reads, the same number as the score ring, so the overdue penalty never makes them disagree
    const ring = html.match(/<div class="ring"[\s\S]*?<b>([\d.]+)<\/b>/)[1];
    assert.equal(ring, String(featureScore(c)), c.slug);
    // The tooltip states the whole penalty, even where the score floors at 0
    const off = overdueOff(c);
    if (off) assert.match(sec, new RegExp(`<title>Score [\\d.]+ of \\d+: ${off} off for lacking [^<]+${off > total ? ', floored at 0' : ''}</title>`), c.slug);
    assert.match(sec, new RegExp(`<text class="tl-score"[^>]*><title>Score ${ring.replace('.', '\\.')} of ${SCORED.length}: [^<]+</title>score ${ring.replace('.', '\\.')}</text>`), c.slug);
  }
});

test('every feature has its own icon, drawn from a sprite every page carries', () => {
  const icons = data.features.map(f => f.icon);
  assert.equal(new Set(icons).size, icons.length, 'one icon per column');
  for (const f of data.features) assert.ok(fs.existsSync(path.join(out, 'assets', 'icons', 'features', `${f.icon}.svg`)), f.icon);
  assert.ok(fs.existsSync(path.join(out, 'assets', 'icons', 'features', 'LICENSE')), 'the Lucide license ships with the icons');
  const home = read('index.html');
  for (const page of [home, read('clients/claude-code/index.html'), read('features/tasks/index.html')]) {
    for (const f of data.features) assert.ok(page.includes(`<symbol id="fi-${f.id}" viewBox="0 0 24 24">`), f.id);
    assert.ok(!/<symbol[^>]*>[^]*?<(?!\/?(?:symbol|g|path|circle|rect|line|polyline|polygon|ellipse)\b)[a-z]/.test(page.slice(page.indexOf('<svg class="sprite"'), page.indexOf('</svg>', page.indexOf('<svg class="sprite"')))), 'the sprite holds shapes only');
  }
  // The matrix header, the filter chips and the column definitions show each icon next to its label
  for (const [k] of COLUMNS) assert.match(home, new RegExp(`<th data-k="${k}"[^>]*><button type="button" class="sort" data-sort="${k}"><svg class="fi" aria-hidden="true" focusable="false"><use href="#fi-${k}"/></svg>`), k);
  for (const [k] of COLUMNS.filter(([k]) => k !== 'protocol')) assert.match(home, new RegExp(`data-feat="${k}" aria-pressed="false"><svg class="fi" aria-hidden="true" focusable="false"><use href="#fi-${k}"/>`), k);
  assert.match(read('features/events/index.html'), /<h1 class="fh1"><span class="fh-ico"><svg class="fi" aria-hidden="true" focusable="false"><use href="#fi-events"\/><\/svg><\/span>Which MCP clients support Events\?<\/h1>/);
});

test('an icon file with anything but plain shapes fails the build', async () => {
  const { iconShapes, ICON_DIR } = await import('./icons.mjs');
  assert.ok(iconShapes('bell-ring').shapes);
  assert.match(iconShapes('../../package').error, /kebab case/);
  assert.match(iconShapes('not-an-icon-we-have').error, /missing/);
  const name = 'zz-test-hostile';
  const file = path.join(import.meta.dirname, '..', ICON_DIR, `${name}.svg`);
  try {
    for (const bad of ['<script>alert(1)</script>', '<path d="M0 0" onload="alert(1)"/>', '<a href="https://evil.example/"><path d="M0 0"/></a>', '<path d="M0 0" fill="url(https://evil.example/)"/>']) {
      fs.writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${bad}</svg>`);
      assert.ok(iconShapes(name).error, bad);
    }
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test('a client name cannot break out of the timeline markup', async () => {
  const { clientTimeline } = await import('./timeline.mjs');
  const c = data.clients.find(x => clientTimeline(data, x, k => `/features/${k}/`));
  const html = clientTimeline(data, { ...c, name: 'X"><a href="https://evil.example/">y</a><i a="' }, k => `/features/${k}/`);
  assert.ok(!html.includes('<a href="https://evil.example/"'));
  assert.ok(!html.includes('<i a='));
});

test('hover cards and answers render the evidence Markdown, and search engines get it as plain text', () => {
  const html = read('index.html');
  const cells = [...html.matchAll(/<a href="[^"]*" data-evh="([^"]*)"/g)].map(m => m[1]);
  assert.ok(cells.length > 100, 'matrix cells carry rendered evidence');
  assert.ok(cells.some(h => h.includes('&lt;ul&gt;&lt;li&gt;')), 'a list renders as a list');
  // What the browser hands app.js after decoding the attribute may hold only the renderer's own tags
  const decode = h => h.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  assert.ok(cells.every(h => !h.includes('<')), 'evidence HTML stays attribute-escaped');
  const tags = new Set(cells.flatMap(h => [...decode(h).matchAll(/<([a-z0-9]+)/gi)].map(m => m[1].toLowerCase())));
  assert.deepEqual([...tags].filter(t => !['p', 'ul', 'li', 'strong', 'em', 'code', 'a'].includes(t)), []);
  assert.ok(cells.every(h => [...decode(h).matchAll(/<a ([^>]*)>/g)].every(m => /^href="https:\/\/[^"]+"( rel="nofollow")?$/.test(m[1]))), 'links are https only');
  const evil = decode(attr(evidenceHtml('Text <script>alert(1)</script> and <img src=x onerror=alert(1)> and [x](javascript:alert(1))')));
  assert.ok(!/<script|<img|javascript:[^<]*<\/a>|href="javascript/i.test(evil), evil);
  assert.match(html, /<div class="fa"><p>The highest ranked MCP clients as of [^<]+:<\/p><ul><li><strong>S tier:<\/strong>/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(m => JSON.parse(m[1])['@graph'] ?? [JSON.parse(m[1])]);
  const answers = ld.filter(n => n['@type'] === 'FAQPage').flatMap(n => n.mainEntity.map(q => q.acceptedAnswer.text));
  assert.ok(answers.length && answers.every(t => !t.includes('**') && !/^- /m.test(t)), 'JSON-LD answers are plain text');
});

test('a logo SVG may only draw', () => {
  for (const bad of ['<svg><script>alert(1)</script></svg>', '<svg onload="x()"/>', '<svg><a href="javascript:x()"/></svg>', '<svg><s:foreignObject><p>x</p></s:foreignObject></svg>',
    '<svg><use href="&#x6a;avascript:x"/></svg>', '<svg><style>*{}</style></svg>', '<svg><use xlink:href="https://evil.example/x.svg#a"/></svg>', '<svg><rect fill="url(https://evil.example/a)"/></svg>', '<svg><rect fill="u\\72l(https://evil.example/a)"/></svg>', '<svg><desc> a="</desc><svg onload="x()"/></svg>', '<svg><desc> a="</desc><rect fill="url(https://evil.example/a)"/></svg>',
    '<svg><rect style="mask-image:image-set(\'https://evil.example/a.png\' 1x)"/></svg>', '<svg><rect fill=red onload=x/></svg>', '<?xml-stylesheet href="https://evil.example/a.css"?><svg/>', '<svg xml:base="https://evil.example/"><rect fill="url(\'#g\')"/></svg>'])
    assert.ok(svgProblem(bad), bad);
  // A hostile file at the size cap is still checked in linear time
  const t0 = performance.now();
  assert.ok(svgProblem('<svg>' + '<!--'.repeat(24_000)));
  assert.ok(svgProblem('<?xml ' + '?'.repeat(99_000)));
  assert.ok(performance.now() - t0 < 500, 'linear');
  assert.equal(svgProblem('<svg viewBox="0 0 24 24"><defs><linearGradient id="g"/></defs><path d="M0 0h24v24H0z" fill="url(#g)" stroke="url(\'#g\')"/><use href="#g"/></svg>'), null);
});

test('the worker sends the hardening headers, and sandboxes SVGs', async () => {
  const { default: worker } = await import('../worker/index.js');
  const env = { ASSETS: { fetch: async () => new Response('x', { status: 200 }) } };
  const page = (await worker.fetch(new Request('https://mcpclients.dev/'), env)).headers;
  assert.match(page.get('Content-Security-Policy'), /object-src 'none'/);
  assert.doesNotMatch(page.get('Content-Security-Policy'), /sandbox/);
  assert.equal(page.get('X-Frame-Options'), 'DENY');
  assert.equal(page.get('Cross-Origin-Opener-Policy'), 'same-origin');
  assert.equal(page.get('Strict-Transport-Security'), 'max-age=63072000');
  assert.match(page.get('Permissions-Policy'), /camera=\(\)/);
  const svg = (await worker.fetch(new Request('https://mcpclients.dev/assets/logos/x.svg'), env)).headers;
  assert.match(svg.get('Content-Security-Policy'), /; sandbox$/);
});

test('the tier explanation states the whole overdue penalty, and says when the score floors at 0', () => {
  let floored = 0;
  for (const c of data.clients.filter(c => c.overdue.length && !c.tier_note)) {
    const off = overdueOff(c), base = baseScore(c);
    const html = read(`clients/${c.slug}/index.html`);
    // An unmaintained client's explanation names that instead of its points
    if (!html.includes('</strong> feature points')) continue;
    assert.ok(html.includes(`${off} point${off === 1 ? '' : 's'} off for lacking`), c.slug);
    assert.equal(html.includes('floored at 0'), off > base, c.slug);
    if (off > base) floored++;
  }
  assert.ok(floored > 0, 'at least one client floors at 0, so the wording is exercised');
});

test('the IndexNow key file is served at the site root, and every sitemap page on this host is pinged', async () => {
  const { KEY, sitemapUrls, cappedText, warning } = await import('../scripts/indexnow.mjs');
  assert.equal(warning('bad\n::add-mask::x\r50%'), '::warning::bad%0A::add-mask::x%0D50%25', 'a remote body cannot start its own workflow command');
  assert.match(KEY, /^[a-f0-9]{32}$/);
  assert.equal(read(`${KEY}.txt`), KEY);
  const xml = read('sitemap.xml');
  assert.deepEqual(sitemapUrls(xml), [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]));
  const s = '<url><loc>https://mcpclients.dev/a/</loc></url><url><loc>https://other.example/b/</loc></url><url><loc>https://mcpclients.dev/c/</loc>';
  assert.deepEqual(sitemapUrls(s), ['https://mcpclients.dev/a/'], 'this host only, and only closed entries');
  const t = performance.now();
  sitemapUrls('<url>'.repeat(1_000_000));
  assert.ok(performance.now() - t < 2000, 'an unclosed sitemap stays linear');
  assert.ok((await cappedText(new Response('x'.repeat(12_000_000)))).length < 12_000_000, 'a huge sitemap is cut while it downloads');
});

test('IndexNow reads the sitemap from workers.dev only when the site answers 403', async () => {
  const { fetchSitemap } = await import('../scripts/indexnow.mjs');
  const http = await import('node:http');
  const serve = status => new Promise(ok => { const srv = http.createServer((req, res) => { res.statusCode = status; res.end(`<urlset>${status}</urlset>`); }).listen(0, '127.0.0.1', () => ok(srv)); });
  const [blocked, broken, worker] = await Promise.all([serve(403), serve(500), serve(200)]);
  const at = srv => `http://127.0.0.1:${srv.address().port}`;
  try {
    assert.equal(await fetchSitemap([at(blocked), at(worker)]), '<urlset>200</urlset>');
    await assert.rejects(fetchSitemap([at(broken), at(worker)]), /HTTP 500/, 'any other failure stays a failure');
    await assert.rejects(fetchSitemap([at(blocked)]), /HTTP 403/, 'no fallback set: the 403 is reported');
  } finally { for (const srv of [blocked, broken, worker]) srv.close(); }
});

test('the MCP server at /mcp answers 2026-07-28 and initialize-era clients from data.json, read-only', async () => {
  const { default: worker } = await import('../worker/index.js');
  const ASSETS = { fetch: async req => new URL(req.url).pathname === '/data.json' ? new Response(read('data.json')) : new Response('', { status: 404 }) };
  const rpc = async (method, params, headers) => {
    const res = await worker.fetch(new Request('https://mcpclients.dev/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), { ASSETS });
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
    const body = await res.text();
    return JSON.parse(body.startsWith('{') ? body : body.match(/^data: (.*)$/m)[1]);
  };
  const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
  const modern = (method, params, name) => rpc(method, { ...params, _meta }, { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method, ...(name && { 'Mcp-Name': name }) });

  const discover = (await modern('server/discover', {})).result;
  assert.deepEqual(discover.supportedVersions, ['2026-07-28']);
  assert.equal(discover._meta['io.modelcontextprotocol/serverInfo'].version, data.as_of);
  const { tools } = (await modern('tools/list', {})).result;
  assert.deepEqual(tools.map(t => t.name), ['list_features', 'find_clients', 'get_client', 'compare_clients']);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.annotations.destructiveHint));

  const call = async (name, args) => (await modern('tools/call', { name, arguments: args }, name)).result;
  const tasks = await call('find_clients', { feature: 'tasks' });
  const yes = JSON.parse(read('data.json')).clients.filter(c => c.cells.tasks.value === 'y');
  assert.equal(tasks.content[0].text.split('\n').filter(l => l.startsWith('- ')).length, yes.length);
  for (const c of yes) assert.ok(tasks.content[0].text.includes(c.url), c.slug);
  const tiers = (await call('find_clients', { feature: 'tasks', support: 'yes_or_partial' })).content[0].text.match(/\(([SABCD]) tier/g).map(t => t[1]);
  assert.deepEqual(tiers, [...tiers].sort((a, b) => 'SABCD'.indexOf(a) - 'SABCD'.indexOf(b)), 'best tier first across CLIs and apps');
  const features = (await call('list_features', {})).content[0].text;
  for (const k of FEATURE_IDS) assert.ok(features.includes(`/features/${k}/`), k);
  assert.ok(!features.includes('/features/protocol/'), 'the spec version has no feature page');
  // Every client lands in exactly one bucket, so the counts add up for apps (n/a on CLIs) and protocol (not published)
  for (const block of features.split('\n## ')) {
    const nums = [...block.matchAll(/(?:yes|partial|no|not applicable|not published): (\d+)/g)].map(m => +m[1]);
    assert.equal(nums.reduce((a, b) => a + b, 0), data.clients.length, block.slice(0, 40));
  }
  const unpublished = JSON.parse(read('data.json')).clients.filter(c => c.cells.protocol.value === 'not published');
  const noProtocol = (await call('find_clients', { feature: 'protocol', support: 'no' })).content[0].text;
  for (const c of unpublished) assert.ok(!noProtocol.includes(c.url), `${c.slug} is unknown, not no`);
  const na = (await call('find_clients', { feature: 'apps', support: 'not_applicable' })).content[0].text;
  assert.ok(data.clients.filter(c => c.cells.apps.value === 'na').every(c => na.includes(c.name)));
  const zed = (await call('get_client', { client: 'Zed' })).content[0].text;
  for (const k of Object.keys(data.clients.find(c => c.slug === 'zed').cells)) assert.ok(zed.includes(data.clients.find(c => c.slug === 'zed').cells[k].source), k);
  assert.equal((await call('get_client', { client: 'copilot' })).isError, true, 'two clients match, so it asks which');
  assert.equal((await call('compare_clients', { clients: ['codex', 'nope'] })).isError, true);
  assert.match((await call('compare_clients', { clients: ['codex', 'zed'] })).content[0].text, /^\| Feature \| Codex \| Zed \|/);

  const legacy = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(legacy.result.protocolVersion, '2025-06-18');
  const old = await rpc('tools/call', { name: 'list_features', arguments: {} }, { 'MCP-Protocol-Version': '2025-06-18' });
  for (const f of data.features) assert.ok(old.result.content[0].text.includes(`(\`${f.id}\`)`), f.id);
});

test('the MCP server card and AI Catalog describe the live endpoint and are cacheable', async () => {
  const { default: worker } = await import('../worker/index.js');
  const ASSETS = { fetch: async () => new Response(read('data.json')) };
  const get = (p, headers) => worker.fetch(new Request(`https://mcpclients.dev${p}`, { headers }), { ASSETS });
  const catalog = await get('/.well-known/ai-catalog.json');
  assert.equal(catalog.headers.get('Content-Type'), 'application/ai-catalog+json');
  const entry = (await catalog.json()).entries[0];
  assert.equal(entry.type, 'application/mcp-server-card+json');
  const res = await get(new URL(entry.url).pathname);
  assert.equal(res.headers.get('Content-Type'), 'application/mcp-server-card+json');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  for (const h of ['Strict-Transport-Security', 'X-Content-Type-Options', 'Content-Security-Policy', 'X-Frame-Options']) assert.ok(res.headers.get(h), h);
  const card = await res.json();
  for (const k of ['$schema', 'name', 'version', 'description']) assert.ok(card[k], k);
  assert.ok(card.description.length <= 100 && /^[\w.-]+\/[\w.-]+$/.test(card.name));
  assert.deepEqual(card.remotes.map(r => [r.type, r.url]), [['streamable-http', 'https://mcpclients.dev/mcp']]);
  assert.ok(card.remotes[0].supportedProtocolVersions.includes('2026-07-28'));
  const tag = res.headers.get('ETag');
  for (const inm of [tag, tag.replace(/^W\//, ''), `"other", ${tag}`, '*']) assert.equal((await get('/mcp/server-card', { 'If-None-Match': inm })).status, 304, inm);
  assert.equal((await get('/mcp/server-card', { 'If-None-Match': '"other"' })).status, 200);
  assert.equal((await worker.fetch(new Request('https://mcpclients.dev/mcp', { method: 'OPTIONS' }), { ASSETS })).status, 204);
});
