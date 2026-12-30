// The website, generated from data/ into dist/. Cloudflare Workers Builds runs `npm run site` and deploys it
// with worker/index.js on every push to main. No Chrome needed: the share cards are drawn by `npm run build`.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, COLUMNS, HARNESS, TIERS, GROUPS, SCORED, S_SHARE, S_POINTS, DUE_MONTHS, OVERDUE_PENALTY, load, protocolGrade, formatDate, baseScore, featureScore, overdueOff, rubric, rubricLifts } from './data.mjs';
import { TIER_COLOR, logo, esc, attr } from './images.mjs';
import { fixText, escText, encUrl } from './markdown.mjs';
import { evidenceHtml, evidencePlain, evidenceLead, inlineHtml, inlinePlain } from './evidence.mjs';
import { changelog, splitRecent, plainEvent, forFeature, KINDS, KIND_LABEL, RECENT_DAYS, CHANGES_PAGE } from './changelog.mjs';
import { timelineSection, clientTimeline, featureTimeline } from './timeline.mjs';
import { KEY as INDEXNOW_KEY } from '../scripts/indexnow.mjs';
import { fi, sprite } from './icons.mjs';

const pkg = JSON.parse(fs.readFileSync(ROOT + 'package.json', 'utf8'));
const SITE = pkg.homepage.replace(/\/$/, '');
const REPO = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
const TITLE = 'MCP clients scorecard';
const SO = 'https://www.stackone.com';
const FEATURES = COLUMNS.filter(([k]) => k !== 'protocol');
const LABEL = Object.fromEntries(COLUMNS);
const MARK = { y: 'Yes', p: 'Partial', n: 'No', na: 'n/a' };
const METHOD = { probe: 'live probe', source: 'source code', docs: 'docs', changelog: 'changelog', issue: 'issue' };
const GRADE = { g: 'current spec', a: 'one version behind', rd: 'older spec', x: 'not published' };
const clientUrl = c => `/clients/${c.slug}/`;
// One page per feature column. The spec version is a version, not yes, partly or no, so it has none
const featureUrl = k => `/features/${k}/`;
const FEATURES_URL = '/features/';
const shortUrl = u => u.replace(/^https:\/\/(www\.)?/, '').replace(/[?#].*$/, '');

export function buildSite(out) {
  const model = load();
  const { data } = model;
  const events = changelog(model);
  fs.rmSync(out, { recursive: true, force: true });
  const write = (f, s) => {
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.writeFileSync(path.join(out, f), s);
  };
  // Share cards are drawn by `npm run build` and committed, so this build needs no Chrome
  const ogImage = name => {
    if (!fs.existsSync(ROOT + `assets/og/${name}.png`)) throw new Error(`assets/og/${name}.png is missing: run npm run build`);
    return `${SITE}/og/${name}.png`;
  };
  const faq = homeFaq(data, events);
  // Each page and its Markdown copy, which opens with the same title, description and canonical URL
  // The feature icons every page draws from (render/icons.mjs)
  const icons = sprite(data.features);
  const both = (dir, meta, md) => {
    write(`${dir}index.html`, page({ ...meta, icons }));
    write(`${dir}index.md`, frontmatter(meta) + md);
  };

  both('', {
    title: 'MCP clients ranked: who supports MCP Apps, Skills, Tasks and more',
    description: `${data.clients.length} MCP clients ranked S to D on ${COLUMNS.length} checks, with a linked, dated source for every cell. ${(s => (s.length ? `S tier: ${s.join(', ')}.` : 'No client is S tier yet.'))(byRank(data).filter(c => c.tier === 'S').map(c => c.name))}`,
    path: '/',
    image: ogImage('index'),
    modified: data.as_of,
    jsonld: homeJsonld(data, faq),
    markdown: '/index.md',
    body: home(data, events, faq),
  }, homeMarkdown(data, faq, events));
  data.clients.forEach((c, i) => {
    const qa = clientFaq(data, c);
    both(`clients/${c.slug}/`, {
      title: `${c.name} MCP support: ${c.tier} tier, ${supportLine(c)} features`,
      description: `${summary(data, c)} Every cell links to a dated source.`,
      path: clientUrl(c),
      image: ogImage(c.slug),
      modified: clientModified(c, events),
      jsonld: clientJsonld(data, c, qa, events),
      markdown: `${clientUrl(c)}index.md`,
      body: clientPage(data, c, qa, data.clients[i - 1], data.clients[i + 1]),
    }, clientMarkdown(data, c, qa));
    // Rendered evidence for the hover cards, fetched by app.js only when a reader adds this client to a comparison
    write(`clients/${c.slug}/evidence.json`, JSON.stringify(Object.fromEntries(COLUMNS.map(([k]) => [k, evidenceHtml(c.cells[k].evidence)]))));
  });
  const featuresQa = featuresFaq(data);
  both('features/', {
    title: `MCP client support by feature: ${FEATURES.length} features, ${data.clients.length} clients`,
    description: `One page per MCP feature we check, from ${FEATURES.slice(0, 3).map(([, l]) => l).join(', ')} to ${FEATURES.at(-1)[1]}: which clients support it, with a dated source for every cell.`,
    path: FEATURES_URL,
    image: ogImage('index'),
    modified: featuresModified(data, events),
    jsonld: featuresJsonld(data, events, featuresQa),
    markdown: `${FEATURES_URL}index.md`,
    body: featuresIndex(data, featuresQa),
  }, featuresMarkdown(data, featuresQa));
  for (const f of data.features.filter(f => f.id !== 'protocol')) {
    const dir = featureUrl(f.id);
    const own = forFeature(events, f.id);
    const qa = featureFaq(data, f);
    both(dir.slice(1), {
      title: `${f.label} support in MCP clients: ${countLine(data, f.id, true)}`,
      description: `${inlinePlain(featureAnswer(data, f.id, f.label))} Every cell links to a dated source.`,
      path: dir,
      image: ogImage('index'),
      modified: featureModified(data, f.id, events),
      jsonld: featureJsonld(data, f, qa, events),
      markdown: `${dir}index.md`,
      feeds: [[`${dir}changelog.xml`, `${f.label} changes`]],
      body: featurePage(data, f, own, qa),
    }, featureMarkdown(data, f, qa, own));
    write(`${dir.slice(1)}changelog.json`, JSON.stringify(changelogJson(data, own, { feature: f.id, label: f.label, url: SITE + dir }), null, 2) + '\n');
    write(`${dir.slice(1)}changelog.xml`, atom(data, own, { self: `${SITE + dir}changelog.xml`, alternate: SITE + dir, title: `${TITLE}: ${f.label}`, subtitle: `${f.label} in MCP clients: the spec milestone, clients shipping it and every recheck that moved it` }));
  }
  write('404.html', page({ icons, title: `Not found: ${TITLE}`, description: 'Page not found', path: '/404', image: ogImage('index'), noindex: true, body: '<main class="wrap narrow"><h1>Not found</h1><p><a href="/">Back to the tier list</a></p></main>' }));
  write('data.json', JSON.stringify(publicData(data), null, 2) + '\n');
  // Workers Builds sets WORKERS_CI_COMMIT_SHA; the live job in build.yml reads this file back to confirm the deploy
  write('version.json', JSON.stringify({ as_of: String(data.as_of), commit: process.env.SITE_COMMIT || process.env.WORKERS_CI_COMMIT_SHA || null }) + '\n');
  write('llms.txt', llms(data));
  write('llms-full.txt', llmsFull(data, events));
  write('robots.txt', ROBOTS);
  // IndexNow engines fetch the key here to confirm a ping comes from this site (scripts/indexnow.mjs)
  write(`${INDEXNOW_KEY}.txt`, INDEXNOW_KEY);
  write('sitemap.xml', sitemap(data, events));
  write('sitemap.md', sitemapMd(data));
  write('changelog.json', JSON.stringify(changelogJson(data, events), null, 2) + '\n');
  write('changelog.xml', atom(data, events));
  // One feed per kind, so a reader who follows tier moves is not sent every recheck
  for (const [k, l] of KINDS) {
    const own = events.filter(e => e.kind === k);
    write(`${kindFeed(k).slice(1)}.json`, JSON.stringify(changelogJson(data, own, { kind: k, label: l }), null, 2) + '\n');
    write(`${kindFeed(k).slice(1)}.xml`, atom(data, own, { self: `${SITE}${kindFeed(k)}.xml`, alternate: `${SITE}/#changes`, title: `${TITLE}: ${l.toLowerCase()}`, subtitle: KIND_SUBTITLE[k] }));
  }
  write('style.css', CSS);
  write('app.js', JS);
  fs.cpSync(ROOT + 'assets/mark.svg', path.join(out, 'favicon.svg'));
  for (const dir of ['logos', 'icons', 'badges', 'fonts']) fs.cpSync(ROOT + `assets/${dir}`, path.join(out, 'assets', dir), { recursive: true, filter: f => !f.endsWith('.md') });
  if (fs.existsSync(ROOT + 'assets/og')) fs.cpSync(ROOT + 'assets/og', path.join(out, 'og'), { recursive: true });
  for (const png of ['tiers', 'matrix', 'history-features', 'history-clients']) fs.cpSync(ROOT + `assets/${png}.png`, path.join(out, 'assets', `${png}.png`));
  // Short badge URLs for READMEs: /badges/<slug>.svg
  fs.cpSync(ROOT + 'assets/badges', path.join(out, 'badges'), { recursive: true });

  // The home page, the 404 and the features index, then one page per client and per feature
  return { pages: data.clients.length + FEATURES.length + 3, changes: splitRecent(events, String(data.as_of)).recent.length };
}

// ---------- pages

// StackOne brand faces: Stack Sans Text for headings, Geist for text, Geist Mono for figures.
// The pages serve them from assets/fonts/ (style.css); only the share cards, drawn at build time, load them from Google.
const FONTS = '<link href="https://fonts.googleapis.com/css2?family=Stack+Sans+Text:wght@400;500&family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">';
const icon = d => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const SEARCH = icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>');
const GITHUB = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" stroke="none" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
const STACKONE = '<img class="wordmark" src="/assets/logos/stackone-white.svg" alt="StackOne" width="90" height="12">';
const groupLabel = g => (g === 'cli' ? 'CLI' : 'App or IDE');
const badgeSize = c => { const [, w, h] = fs.readFileSync(ROOT + `assets/badges/${c.slug}.svg`, 'utf8').match(/<svg[^>]*?width="([\d.]+)" height="([\d.]+)"/); return `width="${Math.ceil(w)}" height="${Math.ceil(h)}"`; };
const logoImg = (c, size) => `<span class="lg"><img src="/assets/logos/${attr(c.logo)}" alt="" width="${size}" height="${size}"></span>`;

function page({ title, description, path: p, image, body, icons = '', noindex = false, modified, jsonld, markdown, feeds = [] }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${attr(description)}"><meta name="theme-color" content="#242424"><meta name="color-scheme" content="dark">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${attr(SITE + p)}"><meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">`}<link rel="icon" href="/favicon.svg" type="image/svg+xml">
${markdown ? `<link rel="alternate" type="text/markdown" href="${attr(markdown)}">` : ''}<link rel="alternate" type="application/json" href="/data.json" title="Scorecard data">${feeds.map(([u, t]) => `<link rel="alternate" type="application/atom+xml" href="${attr(u)}" title="${attr(t)}">`).join('')}<link rel="alternate" type="application/atom+xml" href="/changelog.xml" title="Scorecard changes"><meta name="author" content="StackOne">
<meta property="og:type" content="website"><meta property="og:site_name" content="${TITLE}"><meta property="og:title" content="${attr(title)}">
<meta property="og:description" content="${attr(description)}"><meta property="og:url" content="${attr(SITE + p)}"><meta property="og:image" content="${attr(image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">${modified ? `<meta property="og:updated_time" content="${modified}">` : ''}
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@StackOneHQ"><meta name="twitter:title" content="${attr(title)}">
<meta name="twitter:description" content="${attr(description)}"><meta name="twitter:image" content="${attr(image)}">
<link rel="preload" href="/assets/fonts/stack-sans-text.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/assets/fonts/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css?v=${VERSION}"><script src="/app.js?v=${VERSION}" defer></script></head>
<body>${icons}<header class="top"><div class="wrap bar"><div class="brand"><a class="home" href="/" aria-label="${TITLE}, home"><img class="mark" src="/favicon.svg" alt="" width="28" height="28"><span>${TITLE}</span></a><a class="by" href="${SO}/">by ${STACKONE}</a></div>
<nav aria-label="Main"><a href="/#board">Tiers</a><a href="/#matrix">Matrix</a><a href="${FEATURES_URL}">Features</a><a href="/#changes">Changes</a><a href="${REPO}/blob/main/methodology/RUBRIC.md">Method</a></nav>
<button type="button" class="search-btn" data-palette aria-label="Search clients and features">${SEARCH}<span>Search</span><kbd data-mod>Ctrl</kbd><kbd>K</kbd></button>
<a class="btn sm gh" href="${REPO}" aria-label="GitHub repo">${GITHUB}<span>GitHub</span></a></div></header>
${body}
<footer class="foot"><div class="wrap foot-in">
<div class="foot-brand"><a href="${SO}/">${STACKONE.replace('width="90" height="12"', 'width="120" height="16"')}</a>
<p>We test the <a href="${SO}/platform/mcp/">StackOne MCP server</a> against every client on this board, so we keep this list up to date for ourselves anyway, and publish it. StackOne is integration infrastructure for AI agents.</p></div>
<nav class="foot-links" aria-label="Project"><a href="${REPO}">${GITHUB}GitHub repo</a><a href="${FEATURES_URL}">Every feature</a><a href="${REPO}/blob/main/CONTRIBUTING.md">Fix a wrong cell</a><a href="${REPO}/blob/main/methodology/RUBRIC.md">How tiers are scored</a><a href="/data.json">data.json</a><a href="${REPO}#mcp-server">MCP server</a><a href="/llms.txt">llms.txt</a><a href="/index.md">Markdown</a></nav>
<p class="foot-meta">Data MIT licensed · <kbd data-mod>Ctrl</kbd> <kbd>K</kbd> search · <kbd>/</kbd> filter</p></div></footer>
<dialog class="dlg palette" id="palette" aria-label="Search" data-repo="${attr(REPO)}"><div class="pal-in">${SEARCH}<input id="pal-q" type="search" placeholder="Search clients, tiers, features…" autocomplete="off" spellcheck="false" role="combobox" aria-controls="pal-list" aria-expanded="true"><kbd>esc</kbd></div>
<ul class="pal-list" id="pal-list" role="listbox"></ul><div class="pal-ft"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd data-mod>Ctrl</kbd><kbd>↵</kbd> new tab</span></div></dialog>
</body></html>
`;
}

function filterAttrs(data, c) {
  const [y, p, na] = ['y', 'p', 'na'].map(v => FEATURES.filter(([k]) => c.cells[k].value === v).map(([k]) => k));
  const hay = [c.name, c.slug, groupLabel(c.group), c.group, `${c.tier}-tier`, ...y.concat(p).map(k => LABEL[k])].join(' ').toLowerCase();
  return `data-client="${attr(c.slug)}" data-group="${c.group}" data-tier="${c.tier}" data-y="${y.join(' ')}" data-p="${p.join(' ')}" data-na="${na.join(' ')}" data-hay="${attr(hay)}"`;
}

const strip = c => `<span class="strip" aria-hidden="true">${FEATURES.map(([k]) => `<i class="bdot ${c.cells[k].value}"></i>`).join('')}</span>`;

// What StackOne wrote while building against these clients, keyed by the column each piece explains
const READING = [
  ['protocol', '/blog/mcp-spec-execution-gap/', 'The MCP 2026-07-28 spec: why agents still stall in production'],
  ['cimd', '/blog/oauth-for-ai-agents/', 'OAuth for AI agents: how it works'],
  ['code_mode', '/blog/mcp-code-mode-agent-context-architecture/', 'MCP code mode: keeping tool responses out of agent context'],
  ['tool_search', '/blog/mcp-tool-search-bm25-tfidf-hybrid/', 'Comparing BM25, TF-IDF and hybrid search for MCP tool discovery'],
  [null, '/blog/agent-tool-count-ceiling/', 'Why AI agent accuracy drops as the tool count grows'],
  [null, '/blog/mcp-token-optimization/', 'MCP token optimization: four approaches compared'],
];
// stackone.com setup guides for clients on this board
const SO_GUIDE = { chatgpt: 'chatgpt', 'claude-app': 'claude', 'claude-code': 'claude-code', codex: 'codex', cursor: 'cursor', goose: 'goose', 'vs-code': 'vscode' };

function home(data, events, faq) {
  const perTier = Object.fromEntries(TIERS.map(t => [t, data.clients.filter(c => c.tier === t).length]));
  const shareText = `${data.clients.length} MCP clients ranked S to D, with a source behind every cell`;
  const supporters = k => data.clients.filter(c => c.cells[k].value === 'y');
  return `<main>
<section class="hero"><div class="wrap hero-in"><div class="hero-copy"><p class="meta-line"><i class="bdot y"></i>Updated ${formatDate(data.as_of)}, rechecked every Monday</p>
<h1>Which MCP clients actually support MCP?</h1>
<p class="lede">We put ${data.clients.length} MCP clients through the same ${COLUMNS.length} checks every week and rank them S to D. Every cell links to what we checked and when.</p>
<div class="ctas"><a class="btn primary" href="#board">Explore the tier list</a><a class="btn" href="${REPO}">${GITHUB}View on GitHub</a></div>
<p class="share-line">Share ${share(shareText, SITE + '/')}</p></div>
${featureExplorer(data)}</div></section>

${changesSection(data, events)}

<section id="board" class="wrap sec"><div class="sec-hd"><h2>Tier list</h2><p class="note">Tiers follow the <a href="${REPO}/blob/main/methodology/RUBRIC.md">rubric</a>. Each dot under a logo is one check, in the same order as the columns below.</p></div>
<div class="cmdbar" role="search"><label class="field">${SEARCH}<span class="sr">Filter clients</span><input id="q" type="search" placeholder="${attr('Filter: a name, "s tier", "cli", a feature…')}" autocomplete="off" spellcheck="false"><kbd>/</kbd></label>
<div class="seg" role="group" aria-label="Client type"><button type="button" data-g="all" aria-pressed="true">All</button>${GROUPS.map(([g, l]) => `<button type="button" data-g="${g}" aria-pressed="false">${esc(l)}</button>`).join('')}</div>
<span class="result mono" id="count" aria-live="polite"><b>${data.clients.length}</b> of ${data.clients.length} clients</span><button type="button" class="reset" id="reset">Clear</button>
<div class="feats" role="group" aria-label="Must support"><span class="lab">Must support</span>${FEATURES.map(([k, l]) => `<button type="button" class="fchip${HARNESS.has(k) ? ' h' : ''}" data-feat="${k}" aria-pressed="false">${fi(k)}${esc(l)}<span class="n">${supporters(k).length + data.clients.filter(c => c.cells[k].value === 'p').length}</span></button>`).join('')}</div></div>
<div class="board"><div class="bhead"><span></span>${GROUPS.map(([, l]) => `<span>${l}</span>`).join('')}</div>
${TIERS.map(t => `<div class="trow t-${t}"><div class="tlabel"><b>${t}</b><small>${perTier[t]} client${perTier[t] === 1 ? '' : 's'}</small></div>${GROUPS.map(([g, l]) => `<div class="lane"><span class="glabel">${l}</span>${data.clients.filter(c => c.group === g && c.tier === t).map(c => card(data, c)).join('')}</div>`).join('')}</div>`).join('\n')}
</div>
<div class="legend"><span><i class="bdot y"></i>Yes</span><span><i class="bdot p"></i>Partly</span><span><i class="bdot"></i>No</span><span class="muted dots-order">Dots in column order:${FEATURES.map(([k, l]) => `<span class="fl">${fi(k)}${esc(l)}</span>`).join('<span class="sr">, </span>')}</span></div></section>

<section id="matrix" class="wrap sec"><div class="sec-hd"><h2>Every cell, with its source</h2><p class="note">Hover a cell for the evidence, click it to open the source, and click a column to sort. The <strong>harness</strong> columns show how a client handles tools, which the MCP spec does not define. Each feature has <a href="${FEATURES_URL}">its own page</a>.</p></div>
<div class="mx">${matrix(data)}</div>
<details class="defs"><summary>What each column means</summary><dl>${data.features.map(f => `<div><dt>${fi(f.id)}${f.id === 'protocol' ? esc(f.label) : `<a href="${featureUrl(f.id)}">${esc(f.label)}</a>`}${HARNESS.has(f.id) ? ' <span class="tag">harness</span>' : ''}</dt><dd>${inlineHtml(f.definition)} <a href="${attr(f.url)}">${esc(f.ref)}</a>${READING.filter(([k]) => k === f.id).map(([, p, t]) => ` · <a href="${SO}${p}">${esc(t)}</a>`).join('')}</dd></div>`).join('')}
<div><dt>MCP bugs fixed</dt><dd>The share of the client's MCP issues since ${formatDate(data.bug_window_start)} closed as completed, duplicates removed. <a href="${REPO}/blob/main/methodology/METHODOLOGY.md#mcp-bugs-fixed">How it is counted</a></dd></div></dl></details></section>

${timelineSection(data, featureUrl)}

<section id="reading" class="wrap sec"><div class="sec-hd"><h2>Notes from StackOne</h2><p class="note">We run an MCP server and test it in every one of these clients each week. These are the write-ups that came out of it.</p></div>
<ul class="reading">${READING.map(([k, p, t]) => `<li><a href="${SO}${p}">${esc(t)}</a>${k ? `<span class="muted">${fi(k)}${esc(LABEL[k])}</span>` : ''}</li>`).join('')}</ul></section>


${faqSection(faq, 'wrap sec', ['Top questions', `Who supports what, of ${data.clients.length} clients`])}
</main>
<div class="tray" id="tray" aria-live="polite"><span class="lgs"></span><span class="txt"></span><button type="button" class="btn sm primary" id="tray-go" disabled>Compare</button><button type="button" class="xbtn" id="tray-clear" aria-label="Clear the selection">×</button></div>
<dialog class="dlg cmp-dlg" id="compare" aria-labelledby="cmp-title"><div class="dlg-hd"><h3 id="cmp-title">Compare</h3><button type="button" class="xbtn" data-close aria-label="Close">×</button></div>
${cmpTools('dcmp', `${SITE}/`)}<div class="cmp-out"><p class="cmp-sum" aria-live="polite"></p><div class="cmp-wrap"></div></div></dialog>`;
}

// The hero's product view: who supports the first feature. Each feature is a link to its own page, and app.js turns
// the links into tabs that regroup the same client links, so the page carries every client once
function featureExplorer(data) {
  const [[first, firstLabel]] = FEATURES;
  const ranked = byRank(data);
  const tally = k => ({ y: withValue(data, k, 'y').length, p: withValue(data, k, 'p').length });
  const { y, p } = tally(first);
  const link = (c, r) => `<li><a class="${c.cells[first].value}" href="${clientUrl(c)}" data-c="${attr(c.slug)}" data-r="${r}">${logoImg(c, 24)}<span class="nm">${esc(c.name)}</span><span class="tb t-${c.tier}">${c.tier}</span></a></li>`;
  const links = (...values) => values.flatMap(v => ranked.map((c, r) => (c.cells[first].value === v ? link(c, r) : ''))).join('');
  const rest = (v, label) => `<div${withValue(data, first, v).length ? '' : ' hidden'}><p>${label}</p><ul data-v="${v}">${links(v)}</ul></div>`;
  return `<div class="ask"><nav class="ask-rail" aria-label="Who supports each feature">${FEATURES.map(([k, l]) => `<a href="${featureUrl(k)}" data-ask="${k}"${k === first ? ' class="on"' : ''}>${fi(k)}<span>${esc(l)}</span><b>${tally(k).y}</b></a>`).join('')}</nav>
<div class="ask-main${y + p <= ASK_FEW ? ' few' : ''}" data-few="${ASK_FEW}"><div class="ask-hd"><p class="ask-n"><b>${y}</b><span>of ${ranked.length} clients support<br><strong>${esc(firstLabel)}</strong><span class="ask-p">${p ? `, ${p} partly` : ''}</span></span></p><p class="ask-more"><a href="${featureUrl(first)}">See the proof</a><button type="button" class="link" data-apply="${first}">Filter the tier list</button></p></div>
<div class="ask-meter" aria-hidden="true">${ranked.map((c, i) => `<i class="${i < y ? 'y' : i < y + p ? 'p' : ''}"></i>`).join('')}</div>
<ul class="ask-who">${links('y', 'p')}</ul>
<div class="ask-not">${rest('n', 'Not yet')}${rest('na', 'Does not apply')}</div></div></div>`;
}
// Up to this many supporters, the hero lists them larger in two columns
const ASK_FEW = 12;

const card = (data, c) => `<div class="card t-${c.tier}" ${filterAttrs(data, c)}><a class="card-link" href="${clientUrl(c)}">${logoImg(c, 40)}<span class="nm">${esc(c.name)}</span>${strip(c)}<span class="sr">${supportLine(c)} features</span></a><button type="button" class="cmp-btn" data-cmp="${attr(c.slug)}" aria-pressed="false" aria-label="Compare ${attr(c.name)}">+</button></div>`;

function cellHtml(data, key, cell) {
  if (key === 'protocol') {
    const g = protocolGrade(cell.value, data.spec_versions);
    return `<span class="pv ${g}">${esc(cell.value)}${cell.fallback ? '*' : ''}</span>`;
  }
  const label = key === 'tool_search' && cell.value === 'y' && cell.label ? `<span class="lbl">${esc(cell.label)}</span>` : '';
  return `<img src="/assets/icons/${cell.value}.svg" alt="${MARK[cell.value]}" width="18" height="18">${label}`;
}

function matrix(data) {
  const sortBtn = (key, l, icon = '') => `<button type="button" class="sort" data-sort="${key}">${icon}${esc(l)}</button>`;
  const head = `<tr><th>${sortBtn('name', 'Client')}</th><th>${sortBtn('tier', 'Tier')}</th><th>${sortBtn('fix', 'MCP bugs fixed')}</th>${COLUMNS.map(([k, l]) => `<th data-k="${k}"${HARNESS.has(k) ? ' class="h"' : ''}>${sortBtn(k, l, fi(k))}</th>`).join('')}</tr>`;
  let i = 0;
  const bodies = GROUPS.map(([g, label]) => `<tbody><tr class="grp"><td colspan="${COLUMNS.length + 3}">${label}</td></tr>`
    + data.clients.filter(c => c.group === g).map(c => `<tr ${filterAttrs(data, c)} data-i="${i++}" data-name="${attr(c.name.toLowerCase())}" data-score="${featureScore(c)}" data-fix="${c.fix.kind === 'rate' ? c.fix.ratio : -1}"><th><a href="${clientUrl(c)}"><img src="/assets/logos/${attr(c.logo)}" alt="" width="22" height="22">${esc(c.name)}</a><a class="ext" href="${attr(c.website)}" rel="noopener" aria-label="${attr(c.name)} website" title="${attr(c.name)} website">↗</a></th>`
      + `<td><span class="tb t-${c.tier}">${c.tier}</span></td><td class="fix">${esc(fixText(c.fix))}</td>`
      + COLUMNS.map(([k]) => {
        const cell = c.cells[k];
        return `<td data-k="${k}"${HARNESS.has(k) ? ' class="h"' : ''}><a href="${attr(cell.source)}" data-evh="${attr(evidenceHtml(cell.evidence))}" data-v="${k === 'protocol' ? '' : cell.value}" data-m="${METHOD[cell.method]}" data-ck="${formatDate(cell.checked)}" data-head="${attr(`${c.name}, ${LABEL[k]}`)}" rel="nofollow">${cellHtml(data, k, cell)}</a></td>`;
      }).join('')
      + '</tr>').join('') + '</tbody>').join('');
  return `<table class="matrix"><thead>${head}</thead>${bodies}</table>`;
}

function clientPage(data, c, qa, prev, next) {
  const pageUrl = SITE + clientUrl(c);
  const badge = `${SITE}/badges/${c.slug}.svg`;
  const md = `[![MCP clients scorecard: tier ${c.tier}](${badge})](${pageUrl})`;
  const html = `<a href="${pageUrl}"><img src="${badge}" alt="MCP clients scorecard: tier ${c.tier}"></a>`;
  const links = [['Website', c.website], ['Docs', c.docs], ['Repo', c.repo], c.tracker && ['Issues', `https://github.com/${c.tracker.repo}/issues`]].filter(l => l && l[1]);
  const score = featureScore(c);
  const R = 48, C = +(2 * Math.PI * R).toFixed(1);
  const off = +(C * (1 - score / FEATURES.length)).toFixed(1);
  const checks = COLUMNS.map(([k, l]) => {
    const cell = c.cells[k];
    const f = data.features.find(x => x.id === k);
    const s = cell.since;
    const g = k === 'protocol' && protocolGrade(cell.value, data.spec_versions);
    const value = k === 'protocol'
      ? `<span class="pv ${g}">${esc(cell.value)}</span>${g === 'x' ? '' : ` ${GRADE[g]}`}${cell.fallback ? `, falls back to ${esc(cell.fallback)}` : ''}`
      : `<img src="/assets/icons/${cell.value}.svg" alt="" width="18" height="18">${MARK[cell.value]}${cell.value === 'y' && cell.label ? ` · ${esc(cell.label)}` : ''}`;
    return `<article class="check v-${g || cell.value}" id="check-${k}"><div class="ck-hd"><h3 title="${attr(inlinePlain(f.definition))}">${fi(k)}${k === 'protocol' ? esc(l) : `<a href="${featureUrl(k)}">${esc(l)}</a>`}</h3>${HARNESS.has(k) ? '<span class="tag">harness</span>' : ''}<span class="ck-v">${value}</span></div>
<p class="ck-lead">${esc(leadLine(cell))}</p>
<details class="proof" id="proof-${k}"><summary>See the proof</summary><div class="proof-body">
<p class="proof-def"><em>${inlineHtml(f.definition)}</em></p>
<div class="md">${evidenceHtml(cell.evidence)}</div>
<dl class="proof-meta"><dt>Source</dt><dd><a href="${attr(cell.source)}" rel="nofollow">${METHOD[cell.method]} ↗</a><span class="url">${esc(shortUrl(cell.source))}</span></dd>
<dt>Checked</dt><dd>${formatDate(cell.checked)}${c.version_checked && cell.method === 'probe' ? ` against v${esc(c.version_checked)}` : ''}</dd>
${s ? `<dt>Shipped</dt><dd><a href="${attr(s.source)}" rel="nofollow">${formatDate(s.date)}${s.version ? ` in ${esc(s.version)}` : ''} ↗</a></dd>` : ''}${cell.fallback ? `<dt>Falls back to</dt><dd>${esc(cell.fallback)}</dd>` : ''}${cell.label ? `<dt>How it searches</dt><dd>${esc(cell.label)}${cell.quality ? ` (${cell.quality})` : ''}</dd>` : ''}
<dt>Defined in</dt><dd><a href="${attr(f.url)}" rel="nofollow">${esc(f.ref)} ↗</a></dd></dl>
<p class="proof-edit"><a href="${REPO}/edit/main/data/clients/${c.slug}.yaml">Wrong or out of date? Edit ${esc(c.slug)}.yaml</a></p></div></details>
<div class="src"><a href="${attr(cell.source)}" rel="nofollow">Source: ${METHOD[cell.method]} ↗</a><span>checked ${formatDate(cell.checked)}</span>${s ? `<span>shipped <a href="${attr(s.source)}" rel="nofollow">${formatDate(s.date)}${s.version ? ` in ${esc(s.version)}` : ''}</a></span>` : ''}</div></article>`;
  }).join('\n');
  const pagerLink = (o, cls, dir) => `<a class="${cls}" href="${clientUrl(o)}">${cls === 'next' ? '' : logoImg(o, 28)}<span><small>${dir}</small>${esc(o.name)} · ${o.tier}</span>${cls === 'next' ? logoImg(o, 28) : ''}</a>`;
  return `<main class="wrap t-${c.tier}">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Tier list</a><span>/</span>${esc(c.name)}</nav>
<section class="chero">${`<div class="big lg"><img src="/assets/logos/${attr(c.logo)}" alt="" width="76" height="76"></div>`}
<div><p class="meta-line"><i class="bdot"></i><span>Last checked <time datetime="${lastChecked(c)}">${formatDate(lastChecked(c))}</time>, rechecked every Monday</span></p><h1>${esc(c.name)} <span class="h1-sub">MCP support</span></h1><div class="metas"><span class="meta">${groupLabel(c.group)}</span><span class="meta">${c.version_checked ? `v${esc(c.version_checked)}` : 'hosted'}</span><span class="meta">MCP bugs fixed: ${esc(fixText(c.fix))}</span></div>
<p class="links">${links.map(([l, u]) => `<a href="${attr(u)}">${l} ↗</a>`).join('')}</p></div>
<div class="scorebox"><div class="ring" title="Feature score: yes counts 1, partly counts half, and a spec feature missing ${DUE_MONTHS} months after it shipped costs ${OVERDUE_PENALTY}"><svg viewBox="0 0 112 112" aria-hidden="true"><circle class="trk" cx="56" cy="56" r="${R}" fill="none" stroke-width="9"/><circle class="val" cx="56" cy="56" r="${R}" fill="none" stroke-width="9" stroke-dasharray="${C}" stroke-dashoffset="${off}"/></svg><div><b>${score}</b><span>of ${FEATURES.length}</span></div></div>
<div class="tierbig" title="Tier ${c.tier}">${c.tier}</div></div></section>
<div class="cbar"><div class="ctas"><a class="btn sm" href="#compare" data-cmp-open>${COLS}<span>Compare<span class="wide"> with another client</span></span></a><a class="btn sm" href="${REPO}/edit/main/data/clients/${c.slug}.yaml">${GITHUB}Wrong? Edit ${esc(c.slug)}.yaml</a></div>
<div class="sharebox"><p class="share-line">Share ${share(`${c.name} is ${c.tier} tier on the MCP clients scorecard`, pageUrl)}</p>
<details class="embed" id="embed" data-pop><summary aria-label="Embed the ${attr(c.name)} tier badge"><img src="/badges/${c.slug}.svg" alt="" ${badgeSize(c)}><span>Embed</span></summary>
<div class="embed-pop"><p class="embed-hd"><b>Show your tier</b><span class="muted">The badge updates when the tier does.</span></p>
${[['Markdown', md], ['HTML', html], ['Page link', pageUrl]].map(([l, s]) => `<div class="code"><span class="code-l">${l}</span><pre>${esc(s)}</pre><button type="button" class="btn sm" data-copy="${attr(s)}" aria-label="Copy ${l}">Copy</button></div>`).join('')}</div></details></div></div>
${clientSummary(data, c)}
${c.tier_note ? `<p class="callout">${inlineHtml(c.tier_note)}</p>` : ''}${c.note ? `<p class="callout">${inlineHtml(c.note)}</p>` : ''}
${clientTimeline(data, c, featureUrl)}
<h2 class="checks-hd">Every check, with its source</h2>
<div class="checks">${checks}</div>
${compareSection(data, c)}
${SO_GUIDE[c.slug] ? `<p class="so-note">Connect ${esc(c.name)} to the business apps your team already uses: <a href="${SO}/platform/mcp/ai-agent/${SO_GUIDE[c.slug]}/">set up the StackOne MCP server in ${esc(c.name)}</a>.</p>` : ''}
${faqSection(qa, 'sec', [`About ${c.name}`, 'Feature by feature'])}
<nav class="pager" aria-label="Other clients">${prev ? pagerLink(prev, 'prev', '← previous') : ''}${next ? pagerLink(next, 'next', 'next →') : ''}</nav>
</main>
<dialog class="dlg drawer" id="proof" aria-labelledby="proof-title"><div class="dlg-hd"><h3 id="proof-title"></h3><button type="button" class="xbtn" data-close aria-label="Close">×</button></div><div class="drawer-body"></div></dialog>`;
}

// The summary under the client hero: one sentence, then each value's features as chips that jump to their check card
function clientSummary(data, c) {
  const rows = [['y', 'Supports'], ['p', 'Partly supports'], ['n', 'Does not support']].map(([v, l]) => [v, l, FEATURES.filter(([k]) => c.cells[k].value === v)]).filter(([, , ks]) => ks.length);
  const g = protocolGrade(c.cells.protocol.value, data.spec_versions);
  const t = tierReasons(data, c);
  return `<section class="csum" aria-label="Summary"><div class="csum-main"><p class="csum-lead"><strong>${esc(c.name)}</strong> is <strong class="tword">${c.tier} tier</strong> on the MCP clients scorecard as of ${formatDate(data.as_of)}.</p>
<dl class="csum-rows">${rows.map(([v, l, ks]) => `<div class="v-${v}"><dt><img src="/assets/icons/${v}.svg" alt="" width="16" height="16">${l}<span class="n">${ks.length}</span></dt><dd><ul class="chips">${ks.map(([k, lab]) => `<li><a class="chip" href="#check-${k}">${fi(k)}${esc(lab)}</a></li>`).join('')}</ul></dd></div>`).join('')}
<div class="v-spec"><dt>${fi('protocol')}MCP spec</dt><dd><a class="chip spec" href="#check-protocol">${g === 'x' ? 'Not published' : `<span class="pv ${g}">${esc(c.cells.protocol.value)}</span>${GRADE[g]}`}</a></dd></div></dl></div>
<div class="why"><p><strong>Why ${c.tier} tier:</strong> ${inlineHtml(t.why)}</p>${t.late ? `<p class="why-late">${inlineHtml(t.late)}</p>` : ''}${t.up.length ? `<p class="why-up"><strong>To move up:</strong> ${t.up.map(inlineHtml).join(' ')}</p>` : t.stay ? `<p class="why-up">${t.stay}</p>` : ''}</div></section>`;
}

// The clients a reader most likely weighs this one against: same type first, then the nearest tier, then the nearest score
const peers = (data, c) => data.clients.filter(o => o !== c)
  .map(o => [o, (o.group === c.group ? 0 : 100) + 10 * Math.abs(TIERS.indexOf(o.tier) - TIERS.indexOf(c.tier)) + Math.abs(featureScore(o) - featureScore(c))])
  .sort((a, b) => a[1] - b[1] || a[0].name.localeCompare(b[0].name)).map(([o]) => o);
const CMP_PEERS = 2;
const COLS = icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>');
const PLUS = icon('<path d="M12 5v14M5 12h14"/>');

// The search picker that adds a client to a comparison. app.js fills and opens it; without JS it stays hidden
const picker = id => `<div class="picker"><button type="button" class="btn sm picker-btn" aria-expanded="false" aria-controls="${id}-pop">${PLUS}Add a client</button>
<div class="picker-pop" id="${id}-pop" hidden><div class="picker-in">${SEARCH}<input type="search" placeholder="Search clients" autocomplete="off" spellcheck="false" role="combobox" aria-label="Search clients to add" aria-controls="${id}-list" aria-expanded="true" aria-autocomplete="list"></div><ul class="pal-list picker-list" id="${id}-list" role="listbox" aria-label="Clients"></ul></div></div>`;
const cmpTools = (id, link) => `<div class="cmp-tools">${picker(id)}<label class="toggle"><input type="checkbox" data-cmp-diff>Only differences</label><button type="button" class="btn sm" data-cmp-link data-copy="${attr(link)}">Copy link</button></div>`;

// The comparison table, the same markup app.js draws (cmpHtml there): a row per check, the differing rows marked and
// the best value in each of them highlighted. Every cell carries its evidence for the hover card
function cmpTable(data, cs, pinned) {
  const rank = (k, cell) => (k === 'protocol' ? { g: 3, a: 2, rd: 1, x: 0 }[protocolGrade(cell.value, data.spec_versions)] : { y: 3, p: 2, n: 1, na: 0 }[cell.value]);
  let diffs = 0;
  const rows = COLUMNS.map(([k, l]) => {
    const cells = cs.map(c => c.cells[k]);
    const same = cells.every(x => String(x.value) === String(cells[0].value));
    if (!same) diffs++;
    const top = Math.max(...cells.map(x => rank(k, x)));
    return `<tr class="${same ? 'same' : 'diff'}"><th scope="row">${k === 'protocol' ? `<span class="rh">${fi(k)}${esc(l)}</span>` : `<a class="rh" href="${featureUrl(k)}">${fi(k)}${esc(l)}</a>`}</th>${cs.map((c, i) => {
      const cell = cells[i];
      const v = k === 'protocol' ? `<span class="pv ${protocolGrade(cell.value, data.spec_versions)}">${esc(cell.value)}</span>` : `<img src="/assets/icons/${cell.value}.svg" alt="" width="18" height="18"><span class="w">${MARK[cell.value]}</span>${cell.value === 'y' && cell.label ? `<span class="lbl">${esc(cell.label)}</span>` : ''}`;
      return `<td${!same && rank(k, cell) === top ? ' class="best"' : ''}><span class="cv" tabindex="0" data-cell="${attr(`${c.slug}:${k}`)}" data-src="${attr(cell.source)}" data-evh="${attr(evidenceHtml(cell.evidence))}" data-v="${k === 'protocol' ? '' : cell.value}" data-m="${METHOD[cell.method]}" data-ck="${formatDate(cell.checked)}" data-head="${attr(`${c.name}, ${l}`)}">${v}</span></td>`;
    }).join('')}</tr>`;
  }).join('');
  const fixSame = cs.every(c => fixText(c.fix) === fixText(cs[0].fix));
  const head = `<tr><th scope="col"><span class="sr">Check</span></th>${cs.map(c => `<th scope="col"><div class="who"><a href="${clientUrl(c)}">${logoImg(c, 32)}<span class="nm">${esc(c.name)}</span></a><span class="tb t-${c.tier}" title="${c.tier} tier">${c.tier}</span>${c === pinned ? '' : `<button type="button" class="xbtn" data-cmp-rm="${attr(c.slug)}" aria-label="Remove ${attr(c.name)}">×</button>`}</div></th>`).join('')}</tr>`;
  const sum = cs.length < 2 ? 'Add a client to compare.' : diffs ? `${esc(list(cs.map(c => c.name)))} differ on <b>${diffs}</b> of ${COLUMNS.length} checks.` : `${esc(list(cs.map(c => c.name)))} agree on every check.`;
  return `<p class="cmp-sum" aria-live="polite">${sum}</p><div class="cmp-wrap"><table class="cmp-table n-${cs.length}"><thead>${head}</thead><tbody>${rows}<tr class="${fixSame ? 'same' : 'diff'}"><th scope="row"><span class="rh">MCP bugs fixed</span></th>${cs.map(c => `<td class="fix">${esc(fixText(c.fix))}</td>`).join('')}</tr></tbody></table></div>`;
}

function compareSection(data, c) {
  const near = peers(data, c);
  const cs = [c, ...near.slice(0, CMP_PEERS)];
  return `<section id="compare" class="sec cmp-sec" data-home="${attr(c.slug)}" data-peers="${attr(near.slice(0, 8).map(o => o.slug).join(','))}"><div class="sec-hd"><h2>Compare ${esc(c.name)}</h2><p class="note">Next to the closest clients on the board: the same type, then the nearest tier and score. Rows that differ are marked, with the best value lit. Hover or focus a cell for its evidence.</p></div>
${cmpTools('cmp', `${SITE + clientUrl(c)}#compare=${cs.map(o => o.slug).join(',')}`)}
<div class="cmp-out">${cmpTable(data, cs, c)}</div>
<p class="cmp-all">Every client side by side, with its source: <a href="/#matrix">the full matrix</a>.</p></section>`;
}

const VALUE_HEAD = { y: 'Full support', p: 'Partial support', n: 'No support', na: 'Not applicable' };
const VALUE_ID = { y: 'yes', p: 'partial', n: 'no', na: 'not-applicable' };
const VALUE_PILL = { y: 'Full', p: 'Partial', n: 'No support', na: 'n/a' };
const VALUE_COUNT = { y: 'full', p: 'partial', n: 'not yet', na: 'n/a' };
// Most n evidence only shows an absence, so the fallback says where none was found. An issue is usually a bug
// report, not an absence, so an n cell sourced from one leads with its evidence instead
export const FROM = { probe: 'a live probe', source: 'its source code', docs: 'its docs', changelog: 'its changelog' };

function countLine(data, k, short = false) {
  const y = withValue(data, k, 'y').length, p = withValue(data, k, 'p').length;
  return `${y} of ${data.clients.length}${short ? '' : ' clients support it'}${p ? `, ${p} partly` : ''}`;
}

// Yes, Partial and No in rank order. Yes always shows, so an empty one says nobody supports it yet
const valueGroups = (data, k) => ['y', 'p', 'n', 'na'].map(v => [v, withValue(data, k, v)]).filter(([v, list]) => list.length || v === 'y');

const stop = s => (/[.!?]["')]?$/.test(s) ? s : s.replace(/[;:,]?$/, '.'));
// A period after an abbreviation or an initial does not end a sentence
const NOT_AN_END = /(?:^|[\s(])(?:e\.g|i\.e|vs|etc|cf|[A-Za-z])\.$/;
export const firstSentence = s => {
  for (const end of s.matchAll(/[.!?]["')]?\s(?=\S)/g)) if (!NOT_AN_END.test(s.slice(0, end.index + 1))) return s.slice(0, end.index + end[0].length - 1);
  return s;
};
// The line a card leads with: the plain summary, else the first sentence of the evidence
const leadLine = cell => cell.summary || stop(firstSentence(evidenceLead(cell.evidence).trim()));
const plainLine = cell => (!cell.summary && cell.value === 'n' && FROM[cell.method] ? `No support found in ${FROM[cell.method]}.` : leadLine(cell));

export function glance(data, k) {
  // Unfiltered: valueGroups keeps an empty Full group, so the summary still says nobody fully supports it
  const groups = valueGroups(data, k);
  const logos = list => {
    const named = list.length <= 8;
    return `<ul class="gl-logos${named ? '' : ' dense'}">${list.map(c => `<li><a class="gl-c" href="#${attr(c.slug)}" title="${attr(c.name)}">${logoImg(c, 24)}<span class="${named ? 'gl-nm' : 'sr'}">${esc(c.name)}</span></a></li>`).join('')}</ul>`;
  };
  return `<section class="glance" aria-labelledby="glance-hd"><p class="gl-count" id="glance-hd">${groups.map(([v, list]) => `<span class="v-${v}"><b>${list.length}</b> ${VALUE_COUNT[v]}</span>`).join('<span class="sep" aria-hidden="true">·</span>')}</p>
<div class="gl-cols">${groups.map(([v, list]) => `<div class="gl-col v-${v}"><p class="gl-h"><span class="pill v-${v}">${VALUE_PILL[v]}</span><span class="n">${list.length}</span></p>${list.length ? logos(list) : '<p class="gl-none">None yet</p>'}</div>`).join('')}</div></section>`;
}

function featurePage(data, f, own, qa) {
  const k = f.id, dir = featureUrl(k);
  const na = withValue(data, k, 'na').length;
  const ship = s => `${formatDate(s.date)}${s.version ? ` in ${esc(s.version)}` : ''}`;
  const row = c => {
    const cell = c.cells[k], s = cell.since;
    return `<article class="fcell" id="${attr(c.slug)}" data-v="${cell.value}"><div class="fc-hd"><a class="fc-who" href="${clientUrl(c)}">${logoImg(c, 28)}<span>${esc(c.name)}</span></a><span class="pill v-${cell.value}">${VALUE_PILL[cell.value]}</span></div>
<p class="fc-sum">${esc(plainLine(cell))}</p>
<p class="fc-meta"><span class="tb t-${c.tier}" title="${c.tier} tier">${c.tier}</span><span>tier</span><span class="sep" aria-hidden="true">·</span><span>Checked ${formatDate(cell.checked)}</span>${s ? `<span class="sep" aria-hidden="true">·</span><span>Shipped ${ship(s)}</span>` : ''}${cell.value === 'y' && cell.label ? `<span class="sep" aria-hidden="true">·</span><span>${esc(cell.label)}</span>` : ''}</p>
<details class="fc-ev"><summary>Evidence</summary><div class="fc-ev-body"><div class="md">${evidenceHtml(cell.evidence)}</div>
<p class="fc-src-h">Sources</p><ul class="fc-src"><li><a href="${attr(cell.source)}" rel="nofollow">${cap(METHOD[cell.method])} ↗</a><span class="url">${esc(shortUrl(cell.source))}</span></li>${s ? `<li><a href="${attr(s.source)}" rel="nofollow">Release that shipped it ↗</a><span class="url">${ship(s)}</span></li>` : ''}</ul>
<p class="fc-edit"><a href="${REPO}/edit/main/data/clients/${c.slug}.yaml">Wrong or out of date? Edit ${esc(c.slug)}.yaml</a></p></div></details></article>`;
  };
  const groups = valueGroups(data, k).map(([v, list]) => `<section class="fgroup" id="${VALUE_ID[v]}"><h2><img src="/assets/icons/${v}.svg" alt="" width="22" height="22">${VALUE_HEAD[v]}<span class="n">${list.length}</span></h2>
${list.length ? `<div class="fcells${v === 'n' || v === 'na' ? ' dense' : ''}">${list.map(row).join('\n')}</div>` : `<p class="note">No client fully supports ${esc(f.label)} yet.</p>`}</section>`).join('\n');
  const reading = READING.filter(([r]) => r === k);
  return `<main class="wrap">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Tier list</a><span>/</span><a href="${FEATURES_URL}">Features</a><span>/</span>${fi(k)}${esc(f.label)}</nav>
<section class="fhero"><p class="meta-line"><i class="bdot"></i>Updated ${formatDate(data.as_of)}, rechecked every Monday${HARNESS.has(k) ? ' <span class="tag">harness</span>' : ''}</p>
<h1 class="fh1"><span class="fh-ico">${fi(k)}</span>Which MCP clients support ${esc(f.label)}?</h1>
<p class="fanswer">${inlineHtml(featureLead(data, k, f.label))}</p>
${glance(data, k)}
${adoptionFacts(data, f)}
<p class="fdef">${inlineHtml(f.definition)}${na ? ` It does not apply to ${na} terminal CLIs.` : ''}</p>
<dl class="proof-meta"><dt>Defined in</dt><dd><a href="${attr(f.url)}" rel="nofollow">${esc(f.ref)} ↗</a></dd>
${f.spec_date && f.spec_event ? `<dt>Spec</dt><dd>${esc(f.spec_event)}, <a href="${attr(f.spec_source ?? f.url)}" rel="nofollow">${formatDate(f.spec_date)} ↗</a></dd>` : ''}${reading.map(([, u, t]) => `<dt>Read more</dt><dd><a href="${SO}${u}">${esc(t)}</a></dd>`).join('')}</dl>
<p class="follow">Follow this feature: <a href="${dir}changelog.xml">Atom feed</a> · <a href="${dir}changelog.json">JSON</a></p>
<div class="ctas"><a class="btn" href="/?f=${k}#board">Filter the tier list by ${esc(f.label)}</a><p class="share-line">Share ${share(`Which MCP clients support ${f.label}? ${countLine(data, k)}`, SITE + dir)}</p></div></section>
${featureTimeline(data, k)}
${adoptionOrder(data, k)}
${featureChanges(data, f, own)}
${groups}
<p class="so-note">A cell wrong or out of date? <a href="${REPO}/blob/main/CONTRIBUTING.md">Send a fix with a source</a>.</p>
${faqSection(qa, 'sec')}
</main>`;
}

// The release that first shipped a feature in each supporting client, oldest first
const shipped = (data, k) => data.clients.filter(c => ['y', 'p'].includes(c.cells[k].value) && c.cells[k].since).map(c => ({ c, s: c.cells[k].since, date: String(c.cells[k].since.date) })).sort((a, b) => a.date.localeCompare(b.date) || a.c.name.localeCompare(b.c.name));
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const pct = (x, n) => `${Math.round((100 * x) / n)}%`;
// In whole days: an even count averages its two middle values
export const median = xs => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

// Adoption in four numbers: the share of clients, the last 90 days, the first to ship and how long after the spec.
// The page and its Markdown copy both draw from this
function adoptionStats(data, f) {
  const k = f.id, n = data.clients.length, y = withValue(data, k, 'y').length, p = withValue(data, k, 'p').length;
  const list = shipped(data, k), asOf = String(data.as_of);
  const after = f.spec_date ? list.filter(e => e.date >= String(f.spec_date)).map(e => daysBetween(String(f.spec_date), e.date)) : [];
  return { n, y, p, list, recent: list.filter(e => daysBetween(e.date, asOf) <= 90).length, first: list[0], after, mid: after.length >= 2 ? median(after) : null };
}

function adoptionFacts(data, f) {
  const { n, y, p, list, recent, first, after, mid } = adoptionStats(data, f);
  const facts = [
    ['Adoption', `<b>${pct(y, n)}</b> fully${p ? `, ${pct(p, n)} partly` : ''}`, `${y} and ${p} of ${n} clients`],
    // A feature with no dated release at all (Live tool lists predates the board's dating) has no recent count to show
    ...(list.length ? [['Last 3 months', `<b>${recent ? `+${recent}` : '0'}</b> client${recent === 1 ? '' : 's'}`, 'shipped it']] : []),
    ...(first ? [['First to ship', `<a href="${clientUrl(first.c)}">${esc(first.c.name)}</a>`, formatDate(first.date)]] : []),
    ...(mid !== null ? [['After the spec', `<b>${mid}</b> days`, `median of ${after.length} clients`]] : []),
  ];
  return `<dl class="fstats">${facts.map(([t, v, sub]) => `<div><dt>${t}</dt><dd>${v}<small>${esc(sub)}</small></dd></div>`).join('')}</dl>`;
}

// How long after (or before) the spec a client shipped it, for the early and late list
function specGap(spec, date) {
  const gap = spec ? daysBetween(spec, date) : null;
  return gap === null ? '' : gap > 0 ? `${gap} days after the spec` : gap < 0 ? `${-gap} days before the spec` : 'the day of the spec';
}
const undatedSupporters = (data, k) => data.clients.filter(c => ['y', 'p'].includes(c.cells[k].value) && !c.cells[k].since).sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.name.localeCompare(b.name));

// Early adopters, then the rest in the order they shipped, the supporters with no release date, and the clients that
// do not support it yet, best tier first, so the laggards that matter most lead that list
function adoptionOrder(data, k) {
  const f = data.features.find(x => x.id === k), list = shipped(data, k), spec = f.spec_date ? String(f.spec_date) : null;
  const early = Math.ceil(list.length / 3);
  const when = e => [`${formatDate(e.date)}${e.s.version ? ` in ${esc(String(e.s.version))}` : ''}`, specGap(spec, e.date)].filter(Boolean).join(' · ');
  const who = (c, extra = '') => `<a href="${clientUrl(c)}">${logoImg(c, 24)}<span>${esc(c.name)}</span></a><span class="tb t-${c.tier}" title="${c.tier} tier">${c.tier}</span>${c.cells[k].value === 'p' ? '<span class="pill v-p">Partial</span>' : ''}${extra}`;
  const row = (e, i) => `<li><span class="ao-n">${i + 1}</span>${who(e.c)}<span class="ao-when"><a href="${attr(e.s.source)}" rel="nofollow">${when(e)}</a></span></li>`;
  const undated = undatedSupporters(data, k);
  const missing = withValue(data, k, 'n').sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.name.localeCompare(b.name));
  const block = (title, note, items) => items ? `<div class="ao-col"><h3>${title}</h3><p class="note">${note}</p>${items}</div>` : '';
  return `<section class="fgroup" id="early-and-late"><h2>Early and late</h2><p class="note">Who shipped ${esc(f.label)} first, dated by each client's own release note, and who still has not.</p><div class="ao">
${block('Early adopters', `The first ${early} to ship it.`, list.length ? `<ol class="ao-list">${list.slice(0, early).map(row).join('')}</ol>` : '')}
${block('Followed', 'In the order they shipped.', list.length > early ? `<ol class="ao-list" start="${early + 1}">${list.slice(early).map((e, i) => row(e, early + i)).join('')}</ol>` : '')}
${block(list.length ? 'No release date yet' : 'Supports it', list.length ? 'They support it, but no release note dates it.' : 'Its releases are not dated on the board.', undated.length ? `<ul class="ao-list">${undated.map(c => `<li>${who(c)}</li>`).join('')}</ul>` : '')}
${block('Not yet', 'Best tier first: these are the laggards a buyer notices.', missing.length ? `<ul class="ao-list">${missing.map(c => `<li>${who(c)}</li>`).join('')}</ul>` : '<p class="note">Every client it applies to supports it.</p>')}
</div></section>`;
}

// The feature's changes, newest first: the last 30 days in view, older ones folded
function featureChanges(data, f, own) {
  const { recent, older } = splitRecent(own, String(data.as_of));
  const dir = featureUrl(f.id);
  return `<section class="fgroup" id="history"><h2>Recent changes</h2><p class="note">Its spec milestones, each client shipping ${esc(f.label)} and every weekly recheck that moved it, the last ${RECENT_DAYS} days first. <a href="${dir}changelog.xml">Atom feed</a> · <a href="${dir}changelog.json">JSON</a></p>
${recent.length ? `<ol class="cl">${recent.map(e => eventLi(e)).join('')}</ol>` : `<p class="note">Nothing in the last ${RECENT_DAYS} days.</p>`}
${older.length ? `<details class="cl-more"><summary>Show <span class="cl-n">${older.length}</span> older change${older.length === 1 ? '' : 's'}</summary><ol class="cl">${older.map(e => eventLi(e)).join('')}</ol></details>` : ''}</section>`;
}

function share(text, url) {
  const x = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  const li = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
  return `<a class="slink" href="${attr(x)}" target="_blank" rel="noopener">X</a><a class="slink" href="${attr(li)}" target="_blank" rel="noopener">LinkedIn</a><button type="button" class="slink" data-copy="${attr(url)}">Copy link</button>`;
}

const counts = c => ({ y: FEATURES.filter(([k]) => c.cells[k].value === 'y').length, p: FEATURES.filter(([k]) => c.cells[k].value === 'p').length });
function supportLine(c) {
  const { y, p } = counts(c);
  return `${y}${p ? ` (plus ${p} partly)` : ''} of ${FEATURES.length}`;
}

// ---------- answers for search and AI assistants: one Markdown source, rendered on the page, flattened for JSON-LD, as-is in the Markdown copies

// Keeps the Markdown: the FAQ renders it, so flattening first would let literal text turn into links
const sentence = s => s.trim().replace(/[.;:,]?$/, '.');
const list = (names, and = 'and') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${and} ${names.at(-1)}`);
const byRank = data => [...data.clients].sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || featureScore(b) - featureScore(a) || a.name.localeCompare(b.name));
const withValue = (data, k, v) => byRank(data).filter(c => c.cells[k].value === v);

function summary(data, c) {
  const of = v => FEATURES.filter(([k]) => c.cells[k].value === v).map(([, l]) => l);
  const [y, p, n] = [of('y'), of('p'), of('n')];
  const g = protocolGrade(c.cells.protocol.value, data.spec_versions);
  return [`${c.name} is ${c.tier} tier on the MCP clients scorecard as of ${formatDate(data.as_of)}.`, y.length && `It supports ${list(y)}.`,
    p.length && `It partly supports ${list(p)}.`, n.length && `It does not support ${list(n, 'or')}.`, g === 'x' ? 'It has not published which MCP spec version it supports.' : `It speaks MCP spec ${c.cells.protocol.value} (${GRADE[g]}).`].filter(Boolean).join(' ');
}

// The FAQ leads with what a reader cannot get from one glance at the board (best picks, when each feature went live, what
// is moving), then one "who supports it" row per feature, which carries [question, answer, meta] so the row can show a meter
const shipNote = e => `${e.c.name}${e.s.version ? ` ${e.s.version}` : ''}, ${formatDate(e.date)}`;
const latestFirst = (a, b) => String(b.spec_date).localeCompare(String(a.spec_date));

function homeFaq(data, events) {
  const n = data.clients.length;
  const tier = t => byRank(data).filter(c => c.tier === t).map(c => c.name);
  const top = ['S', 'A', 'B', 'C', 'D'].filter(t => tier(t).length).slice(0, 2);
  const latest = String(data.spec_versions[0]); // newest first (data/meta.yaml)
  const current = byRank(data).filter(c => protocolGrade(c.cells.protocol.value, data.spec_versions) === 'g').map(c => c.name);
  const released = events.find(e => e.key === `spec:${latest}`);
  const specFeatures = data.features.filter(f => f.id !== 'protocol' && f.spec_date && f.spec_event).sort(latestFirst);
  const outsideSpec = data.features.filter(f => f.kind === 'harness').map(f => f.label);
  const undated = data.features.filter(f => f.id !== 'protocol' && f.kind !== 'harness' && !(f.spec_date && f.spec_event)).map(f => f.label);
  const golive = f => {
    const { y, p, first } = adoptionStats(data, f);
    const then = (f.milestones || []).map(m => ` On ${formatDate(m.date)}: ${sentence(m.event)}`).join('');
    const firstShip = first ? ` First to ship: ${shipNote(first)} (${specGap(String(f.spec_date), first.date)}).` : '';
    return `- **${f.label}**, ${formatDate(f.spec_date)}: ${sentence(f.spec_event)}${then}${firstShip} Now ${y} of ${n}${p ? `, ${p} partly` : ''}.`;
  };
  const pace = data.features.filter(f => f.id !== 'protocol').map(f => ({ f, ...adoptionStats(data, f) })).filter(a => a.recent).sort((a, b) => b.recent - a.recent || a.f.label.localeCompare(b.f.label));
  const fresh = splitRecent(events, String(data.as_of)).recent;
  const latestMoves = fresh.filter(e => e.kind === 'support' || e.kind === 'tier').slice(0, 5);
  const keyCount = p => fresh.filter(e => e.key.startsWith(p)).length;
  const rare = FEATURES.map(([k, l]) => [l, withValue(data, k, 'y').map(c => c.name), withValue(data, k, 'p').length]).sort((a, b) => a[1].length - b[1].length || a[2] - b[2] || a[0].localeCompare(b[0])).slice(0, 3);
  return [
    ['What is the best MCP client?', `The highest ranked MCP clients as of ${formatDate(data.as_of)}:\n\n${top.map(t => `- **${t} tier:** ${list(tier(t))}`).join('\n')}\n\nTiers come from ${COLUMNS.length} checks: the MCP spec version and features such as MCP Apps, Skills, Tasks, Events, CIMD and elicitation, plus how the client handles tools (code mode, tool search). Every cell links to a dated source.`],
    ['What is the best MCP client for the terminal, and the best app or IDE?', `The top three of each kind as of ${formatDate(data.as_of)}:\n\n${GROUPS.map(([g, l]) => `- **${l}:** ${list(byRank(data).filter(c => c.group === g).slice(0, 3).map(c => `${c.name} (${c.tier})`))}`).join('\n')}`],
    ['When did each MCP feature go live, and which client shipped it first?', `Newest first. Dates are when the feature entered the spec or became an official extension; first to ship is dated by the client's own release note.\n\n${specFeatures.map(golive).join('\n')}${undated.length ? `\n\n${list(undated)} ${undated.length > 1 ? 'are' : 'is'} in the core spec with no single go-live date on the board.` : ''}${outsideSpec.length ? ` ${list(outsideSpec)} are not in the MCP spec: they are how a client handles tools.` : ''}`],
    ...(pace.length ? [['Which MCP features are clients adopting fastest?', `Counted by release notes: of the clients that shipped each feature, how many did so in the last 3 months.\n\n${pace.slice(0, 4).map(a => `- **${a.f.label}:** ${a.recent} of ${a.list.length}`).join('\n')}`]] : []),
    ...(fresh.length ? [['What changed in MCP client support recently?', `In the last ${RECENT_DAYS} days: **${keyCount('ship:')} features shipped** by clients, **${keyCount('tier:')} tier moves** and **${keyCount('join:')} clients added** to the board.${latestMoves.length ? ` The latest:\n\n${latestMoves.map(e => `- ${formatDate(e.date)}: ${plainEvent(e)}`).join('\n')}` : ''}`]] : []),
    ['Which MCP clients support the latest MCP spec?', `The current MCP spec is ${latest}${released ? `, released on ${formatDate(released.date)}` : ''}. ${current.length ? `**${current.length} of ${n}** clients speak it: ${list(current)}.` : `None of the ${n} clients speaks it yet.`}`],
    ['Which MCP features do the fewest clients support?', rare.map(([l, names, part]) => `- **${l}:** ${names.length ? `${names.length} of ${n}, ${list(names)}` : 'no client fully yet'}${part ? `, plus ${part} partly` : ''}`).join('\n')],
    ['How are the tiers calculated?', `Each client scores points over the ${SCORED.length} feature columns:\n\n- **1 point** for each feature it supports, **half a point** for partial support.\n- **Minus ${points(OVERDUE_PENALTY)}** for each spec feature it lacks once that feature has been in the spec or an official extension for ${DUE_MONTHS} months.\n\nThen the tier:\n\n- **S** needs ${S_PCT}% of the points (${points(S_POINTS)}) on the current MCP spec or the one before it.\n- **A** needs 3 points, **B** needs 2, and the rest is **C**.\n- On an older spec (two or more versions behind), 3 points or more is C when the client fixes under 15% of its MCP issues.\n- A client that publishes neither a spec version nor an issue tracker is B at most.\n- An unmaintained client, or one with 1 point or less on an older spec, is **D**.\n\nThe full rules and the reasons for them are in [the rubric](${REPO}/blob/main/methodology/RUBRIC.md).`],
    ['How often is the MCP clients scorecard updated?', `**Every Monday.** Each cell records the date it was last checked and links to its source: a live probe, the client's source code, its docs or a changelog. The last refresh was on ${formatDate(data.as_of)}.`],
    ...FEATURES.map(([k, l]) => [`Which MCP clients support ${l}?`, featureAnswer(data, k, l), { k, n, y: withValue(data, k, 'y').length, p: withValue(data, k, 'p').length }]),
  ];
}

// The way in to every feature page: what each feature is and how many clients support it
function featuresIndex(data, qa) {
  const n = data.clients.length;
  const tile = ([k, l]) => {
    const f = data.features.find(x => x.id === k);
    const y = withValue(data, k, 'y').length, p = withValue(data, k, 'p').length;
    return `<a class="fx" href="${featureUrl(k)}"><span class="fx-hd"><span class="fh-ico">${fi(k)}</span><span class="fx-t">${esc(l)}</span></span>
<span class="fx-n"><b>${y}</b> of ${n} support it${p ? `, ${p} partly` : ''}</span><svg class="fx-bar" viewBox="0 0 ${n} 6" preserveAspectRatio="none" aria-hidden="true"><rect class="y" width="${y}" height="6"/><rect class="p" x="${y}" width="${p}" height="6"/></svg>
<span class="fx-def">${esc(inlinePlain(f.definition))}</span>${f.spec_date ? `<span class="fx-meta">In the spec since ${formatDate(f.spec_date)}</span>` : ''}</a>`;
  };
  const group = (id, title, note, list) => `<section class="sec fx-sec" id="${id}"><div class="sec-hd"><h2>${title}</h2><p class="note">${note}</p></div><div class="fx-grid">${list.map(tile).join('\n')}</div></section>`;
  return `<main class="wrap">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Tier list</a><span>/</span>Features</nav>
<section class="fhero"><p class="meta-line"><i class="bdot"></i>Updated ${formatDate(data.as_of)}, rechecked every Monday</p>
<h1>MCP client support, feature by feature</h1>
<p class="fanswer">Each feature we check has its own page: which of the ${n} clients support it, the evidence and source behind every cell, and a feed of its changes. The spec version is on each client page instead.</p></section>
${group('spec', 'In the MCP spec', 'Parts of the Model Context Protocol a client implements.', FEATURES.filter(([k]) => !HARNESS.has(k)))}
${group('harness', 'Harness', 'How a client handles tools, which the MCP spec does not define.', FEATURES.filter(([k]) => HARNESS.has(k)))}
${faqSection(qa, 'sec')}
</main>`;
}

// Most and least supported, counting full support only, then the check itself
function featuresFaq(data) {
  const ranked = FEATURES.map(([k, l]) => [l, withValue(data, k, 'y').length]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const say = list => list.map(([l, y]) => `**${l}** (${y} of ${data.clients.length})`).join(', ');
  return [['Which MCP features do the most clients support?', `${say(ranked.slice(0, 3))}.`],
    ['Which MCP features do the fewest clients support?', `${say(ranked.slice(-3).reverse())}.`],
    ['How is each feature checked?', 'Every Monday, each client is rechecked against a live probe, its source code, its docs or its changelog. Every cell links to what was checked and when.']];
}

const featuresModified = (data, events) => FEATURES.map(([k]) => featureModified(data, k, events)).sort().at(-1);

function featuresJsonld(data, events, qa) {
  const url = SITE + FEATURES_URL;
  return { '@context': 'https://schema.org', '@graph': [ORG, WEBSITE,
    { '@type': 'CollectionPage', '@id': url, url, name: 'MCP client support by feature', dateModified: featuresModified(data, events), isPartOf: { '@id': WEBSITE['@id'] }, publisher: { '@id': ORG['@id'] }, breadcrumb: { '@id': `${url}#breadcrumb` },
      mainEntity: { '@type': 'ItemList', numberOfItems: FEATURES.length, itemListElement: FEATURES.map(([k, l], i) => ({ '@type': 'ListItem', position: i + 1, name: l, url: SITE + featureUrl(k) })) } },
    { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`, itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Tier list', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: 'Features', item: url }] },
    faqLd(qa)] };
}

function featuresMarkdown(data, qa) {
  const line = ([k, l]) => `- [${l}](${SITE + featureUrl(k)}index.md): ${countLine(data, k)}. ${inlinePlain(data.features.find(f => f.id === k).definition)}`;
  return ['# MCP client support, feature by feature', '', `Each feature has its own page: which of the ${data.clients.length} clients support it, the evidence and source behind every cell, and a feed of its changes.`, '',
    '## In the MCP spec', '', ...FEATURES.filter(([k]) => !HARNESS.has(k)).map(line), '', '## Harness', '', 'How a client handles tools, which the MCP spec does not define.', '', ...FEATURES.filter(([k]) => HARNESS.has(k)).map(line), '', ...qa.flatMap(([q, a]) => [`### ${q}`, '', a, '']), `Full scorecard: ${SITE}/`, ''].join('\n');
}

function featureAnswer(data, k, l) {
  const n = data.clients.length;
  const y = withValue(data, k, 'y').map(c => c.name), p = withValue(data, k, 'p').map(c => c.name);
  const lead = y.length ? `**${y.length} of ${n}** MCP clients support${y.length === 1 ? 's' : ''} ${l}: ${list(y)}.` : `None of the ${n} MCP clients fully supports ${l} yet.`;
  return `${lead}${p.length ? ` ${list(p)} support${p.length === 1 ? 's' : ''} it partly.` : ''}`;
}

// The feature page's opening line: the counts only, since the logos right under it show every client. The names stay in
// featureAnswer, which the FAQ, the description, JSON-LD and the Markdown copy carry
function featureLead(data, k, l) {
  const n = data.clients.length, y = withValue(data, k, 'y').length, p = withValue(data, k, 'p').length;
  return `${y ? `**${y} of ${n}** MCP clients support${y === 1 ? 's' : ''} ${l}` : `None of the ${n} MCP clients fully supports ${l} yet`}${p ? `, and **${p}** support${p === 1 ? 's' : ''} it partly` : ''}.`;
}

function featureFaq(data, f) {
  const k = f.id, l = f.label, n = data.clients.length;
  const na = withValue(data, k, 'na').length;
  const { y, p, list: dated, recent, first, after, mid } = adoptionStats(data, f);
  const then = (f.milestones || []).map(m => ` On ${formatDate(m.date)}: ${sentence(m.event)}`).join('');
  const firstShip = first ? `${shipNote(first)}${f.spec_date ? ` (${specGap(String(f.spec_date), first.date)})` : ''}` : '';
  const live = f.spec_date && f.spec_event
    ? [[`When did ${l} go live in MCP?`, `**${formatDate(f.spec_date)}:** ${sentence(f.spec_event)}${then}${first ? `\n\nThe first client to ship it was ${firstShip}.` : ''}`]]
    : first ? [[`When did MCP clients start shipping ${l}?`, `${HARNESS.has(k) ? `${l} is not part of the MCP spec: it is how a client handles tools. ` : ''}The first client to ship it was **${firstShip}**.`]] : [];
  const last = dated.at(-1);
  const pace = dated.length ? [[`How fast are MCP clients adopting ${l}?`, `**${recent} client${recent === 1 ? '' : 's'}** shipped it in the last 3 months${last ? `, most recently ${shipNote(last)}` : ''}.${mid !== null ? ` The median client shipped it **${mid} days** after the spec (${after.length} clients).` : ''}`]] : [];
  const missing = byRank(data).filter(c => c.cells[k].value === 'n');
  const topMissing = missing.filter(c => ['S', 'A'].includes(c.tier));
  const gaps = missing.length ? [[`Which leading MCP clients do not support ${l} yet?`, `${topMissing.length ? `${topMissing.length} S or A tier client${topMissing.length === 1 ? ' lacks' : 's lack'} it, best ranked first: ${list(topMissing.slice(0, 6).map(c => `${c.name} (${c.tier})`).concat(topMissing.length > 6 ? [`${topMissing.length - 6} more`] : []))}.` : `No S or A tier client lacks it. The best ranked without it: ${list(missing.slice(0, 3).map(c => `${c.name} (${c.tier})`))}.`} In all, ${missing.length} of ${n} clients do not support it.`]] : [];
  return [...live,
    [`Which MCP clients support ${l}?`, `${featureAnswer(data, k, l)}${na ? ` It does not apply to ${na} terminal CLIs.` : ''}`],
    [`What is ${l} in MCP?`, `${sentence(f.definition)}\n\nIt is defined in [${f.ref}](${f.url}).`],
    ...pace, ...gaps];
}

function clientFaq(data, c) {
  const recent = FEATURES.filter(([k]) => ['y', 'p'].includes(c.cells[k].value) && c.cells[k].since).map(([k, l]) => ({ l, cell: c.cells[k], date: String(c.cells[k].since.date) })).sort((a, b) => b.date.localeCompare(a.date));
  const missing = FEATURES.filter(([k]) => c.cells[k].value === 'n').map(([, l]) => l);
  const why = [[`Why is ${c.name} in ${c.tier} tier?`, tierWhy(data, c)],
    ...(recent.length ? [[`Which MCP features did ${c.name} ship most recently?`, `${daysBetween(recent[0].date, String(data.as_of)) > 90 ? `None in the last 3 months. ` : ''}Newest first, dated by ${c.name}'s own release notes:\n\n${recent.slice(0, 4).map(r => `- **${r.l}**${r.cell.value === 'p' ? ' (partly)' : ''}${r.cell.since.version ? ` in ${r.cell.since.version}` : ''}, ${formatDate(r.date)}`).join('\n')}`]] : []),
    [`Which MCP features is ${c.name} missing?`, missing.length ? `${c.name} does not support ${list(missing, 'or')} yet.` : `None: ${c.name} supports every feature on the board${FEATURES.some(([k]) => c.cells[k].value === 'na') ? ' that applies to it' : ''}, at least partly.`]];
  return [...why, ...COLUMNS.map(([k, l]) => {
    const cell = c.cells[k];
    const s = cell.since;
    const when = `Checked ${formatDate(cell.checked)}${s ? `, shipped ${formatDate(s.date)}${s.version ? ` in ${s.version}` : ''}` : ''}.`;
    if (k === 'protocol') {
      const g = protocolGrade(cell.value, data.spec_versions);
      return [`Which MCP spec version does ${c.name} support?`, `**${g === 'x' ? `${c.name} has not published it` : `${cell.value} (${GRADE[g]})`}.** ${when}\n\n${cell.evidence}`];
    }
    return [`Does ${c.name} support ${l}?`, `**${MARK[cell.value]}.** ${when}\n\n${cell.evidence}`, { k, v: cell.value }];
  })];
}

const points = n => `${n} point${n === 1 ? '' : 's'}`;
const cap = s => s[0].toUpperCase() + s.slice(1);
const another = n => (n === 1 ? 'one more point' : `another ${points(n)}`);
const S_PCT = Math.round(S_SHARE * 100);

// Which rubric rule placed the client, in the words of methodology/RUBRIC.md, and what would move it up. Markdown:
// the client page and its FAQ render the bold, JSON-LD flattens it. Three parts, so the page can show each on its own line
function tierReasons(data, c) {
  if (c.tier_note) return { why: c.tier_note, late: '', up: [] };
  const r = rubric(c, data.spec_versions);
  const off = overdueOff(c);
  const late = off > 0 && !(r.rule === 'inactive' && r.unmaintained) ? `That is after ${points(off)} off for lacking ${list(c.overdue.map(k => LABEL[k]))}, in the spec for ${DUE_MONTHS} months or more${off > baseScore(c) ? ', floored at 0' : ''}.` : '';
  const has = `It scores **${r.score} of ${SCORED.length}** feature points and ${r.spec === 'x' ? '**publishes no MCP spec version**' : `speaks MCP spec **${c.cells.protocol.value}**, ${{ g: 'the current spec', a: 'one version behind', rd: 'an older spec' }[r.spec]}`}`;
  const WHY = {
    inactive: r.unmaintained ? `${c.name} is **no longer maintained**, which puts a client in D whatever it supports.` : `${has}. One point or less on an older spec is D.`,
    top: `${has}. S needs ${points(S_POINTS)} (${S_PCT}% of the feature columns) on the current spec or the one before it, and it meets both.`,
    // the rubric's 15% applies to the exact ratio, so the rate is floored, never rounded up to 15
    lagging: `${has}, and closes **${Math.floor(c.fix.ratio * 1000) / 10}%** of its MCP issues. Three points or more on an older spec with under 15% of MCP issues fixed is C.`,
    unverified: `${has} and has **no public issue tracker**. A client that publishes neither is B at most, since nothing about its MCP support can be checked.`,
    solid: `${has}. Three points or more is A.`,
    some: `${has}. Two points or more is B.`,
    few: `${has}. Under two points is C.`,
  };
  const STEP = {
    score: by => another(by),
    spec: () => `speaking spec ${data.spec_versions[1]} or newer`,
    fix: () => 'fixing 15% or more of its MCP issues',
    tracker: () => 'a public issue tracker',
    maintained: () => 'being maintained again',
  };
  const up = rubricLifts(r).map(l => `${cap(STEP[l.change](l.by))} would put it in ${l.tier}.`);
  return { why: WHY[r.rule], late, up, stay: up.length ? '' : r.tier === 'S' ? 'It stays in S while that holds.' : 'No single change would lift it.' };
}
const tierWhy = (data, c) => { const t = tierReasons(data, c); return [t.why, t.late, ...t.up, t.stay].filter(Boolean).join(' '); };

// The newest check behind a page: its dateModified and sitemap lastmod
const lastChecked = c => COLUMNS.map(([k]) => String(c.cells[k].checked)).sort().at(-1);
const featureChecked = (data, k) => data.clients.map(c => String(c.cells[k].checked)).sort().at(-1);
// When a page last changed: its newest check or the newest changelog event it shows, whichever is later. A rubric change
// or a spec release can move any client's tier or spec grade without a recheck, so both date every client page
const newest = (d, evs) => [d, ...evs.map(e => e.date)].sort().at(-1);
const clientModified = (c, events) => newest(lastChecked(c), events.filter(e => e.client?.slug === c.slug || e.kind === 'rubric' || (e.kind === 'spec' && !e.feature)));
// A feature page lists every client with its tier, so tier moves, rubric changes and clients joining or leaving date it too
const featureModified = (data, k, events) => newest(featureChecked(data, k), [...forFeature(events, k), ...events.filter(e => ['tier', 'rubric', 'client'].includes(e.kind))]);
const sources = urls => [...new Set(urls)].slice(0, 40);
// The first weekly snapshot, when the scorecard was published
const FIRST_SNAPSHOT = fs.readdirSync(ROOT + 'data/history').filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()[0]?.slice(0, 10);
const ORG = { '@type': 'Organization', '@id': `${SO}/#organization`, name: 'StackOne', url: `${SO}/`, logo: `${SO}/stackone-logo.svg`, sameAs: ['https://github.com/StackOneHQ', 'https://x.com/StackOneHQ'] };
const WEBSITE = { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: TITLE, inLanguage: 'en', publisher: { '@id': ORG['@id'] } };
// The questions the FAQPage JSON-LD carries, shown on the page as well, since search engines only accept visible ones
// Option B: the title on the left, one column of questions on the right. Rows that carry meta (a feature) show its icon and
// either the support meter (home) or the client's own value (client page), so the answer reads without opening the row
const CHEV = '<svg class="faq-chev" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>';
function faqSide(m) {
  if (m.v) return `<span class="faq-v v-${m.v}"><img src="/assets/icons/${m.v}.svg" alt="" width="16" height="16">${MARK[m.v]}</span>`;
  return `<span class="faq-m"><svg class="fx-bar" viewBox="0 0 ${m.n} 6" preserveAspectRatio="none" aria-hidden="true"><rect class="y" width="${m.y}" height="6"/><rect class="p" x="${m.y}" width="${m.p}" height="6"/></svg><b aria-hidden="true">${m.y}</b><span class="faq-pp" aria-hidden="true">${m.p ? `+${m.p}` : ''}</span><span class="sr">${m.y} of ${m.n}${m.p ? `, ${m.p} partly` : ''}</span></span>`;
}
const faqItem = ([q, a, m], open) => `<details${m ? ' class="fq"' : ''}${open ? ' open' : ''}><summary>${m ? fi(m.k) : ''}<h3>${esc(q)}</h3>${m ? faqSide(m) : ''}${CHEV}</summary><div class="fa">${evidenceHtml(a)}</div></details>`;
function faqSection(faq, cls, [top, rest] = []) {
  const plain = faq.filter(x => !x[2]), rows = faq.filter(x => x[2]);
  const group = (label, list, first) => `${label ? `<p class="faq-g">${esc(label)}</p>` : ''}<div class="faq-list">${list.map((x, i) => faqItem(x, first && i === 0)).join('')}</div>`;
  const body = plain.length && rows.length ? group(top, plain, true) + group(rest, rows, false) : group('', faq, true);
  return `<section id="faq" class="${cls}"><div class="faq"><div class="faq-side"><h2>Questions</h2></div><div class="faq-main">${body}</div></div></section>`;
}
const faqLd = faq => ({ '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: evidencePlain(a) } })) });

function homeJsonld(data, faq) {
  const ranked = byRank(data);
  return { '@context': 'https://schema.org', '@graph': [ORG, WEBSITE,
    { '@type': 'WebPage', '@id': `${SITE}/`, url: `${SITE}/`, name: TITLE, isPartOf: { '@id': WEBSITE['@id'] }, publisher: { '@id': ORG['@id'] }, dateModified: String(data.as_of), mainEntity: { '@id': `${SITE}/#dataset` } },
    { '@type': 'Dataset', '@id': `${SITE}/#dataset`, name: TITLE, url: `${SITE}/`, description: `Which MCP clients support which parts of the Model Context Protocol, with a linked, dated source for every cell. ${data.clients.length} clients, ${COLUMNS.length} checks.`,
      license: 'https://opensource.org/licenses/MIT', isAccessibleForFree: true, creator: { '@id': ORG['@id'] }, publisher: { '@id': ORG['@id'] }, dateModified: String(data.as_of), isBasedOn: REPO,
      datePublished: FIRST_SNAPSHOT, temporalCoverage: `${FIRST_SNAPSHOT}/${data.as_of}`, version: String(data.as_of), citation: `${REPO}/blob/main/methodology/RUBRIC.md`,
      measurementTechnique: 'Live handshake probes against a local MCP server, the client\'s released source code, vendor docs and dated changelogs, rechecked weekly',
      keywords: ['MCP', 'Model Context Protocol', 'MCP clients', ...FEATURES.map(([, l]) => l)], variableMeasured: COLUMNS.map(([, l]) => l),
      distribution: [{ '@type': 'DataDownload', name: 'data.json', description: 'Every client and every cell with its source, evidence and checked date', encodingFormat: 'application/json', contentUrl: `${SITE}/data.json` },
        { '@type': 'DataDownload', name: 'changelog.json', description: 'Every dated change: clients, feature support, tier moves, rubric changes and spec releases', encodingFormat: 'application/json', contentUrl: `${SITE}/changelog.json` }] },
    { '@type': 'ItemList', '@id': `${SITE}/#tiers`, mainEntityOfPage: { '@id': `${SITE}/` }, name: 'MCP clients ranked by tier', itemListOrder: 'https://schema.org/ItemListOrderAscending', numberOfItems: ranked.length,
      itemListElement: ranked.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: `${c.name} (${c.tier} tier)`, url: SITE + clientUrl(c) })) },
    faqLd(faq)] };
}

function clientJsonld(data, c, qa, events) {
  const url = SITE + clientUrl(c);
  return { '@context': 'https://schema.org', '@graph': [ORG, WEBSITE,
    { '@type': 'WebPage', '@id': url, url, name: `${c.name} MCP support`, description: summary(data, c), dateModified: clientModified(c, events), isPartOf: { '@id': WEBSITE['@id'] },
      publisher: { '@id': ORG['@id'] }, author: { '@id': ORG['@id'] }, breadcrumb: { '@id': `${url}#breadcrumb` }, citation: sources(COLUMNS.map(([k]) => c.cells[k].source)),
      about: { '@type': 'SoftwareApplication', name: c.name, applicationCategory: 'DeveloperApplication', ...(c.website && { url: c.website }), ...(c.version_checked && { softwareVersion: String(c.version_checked) }), ...([c.docs, c.repo].some(Boolean) && { sameAs: [c.docs, c.repo].filter(Boolean) }) } },
    { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`, itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Tier list', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: c.name, item: url }] },
    faqLd(qa)] };
}

function featureJsonld(data, f, qa, events) {
  const url = SITE + featureUrl(f.id);
  return { '@context': 'https://schema.org', '@graph': [ORG, WEBSITE,
    { '@type': 'WebPage', '@id': url, url, name: `${f.label} support in MCP clients`, description: inlinePlain(featureAnswer(data, f.id, f.label)), dateModified: featureModified(data, f.id, events), isPartOf: { '@id': WEBSITE['@id'] },
      publisher: { '@id': ORG['@id'] }, author: { '@id': ORG['@id'] }, breadcrumb: { '@id': `${url}#breadcrumb` }, citation: sources([f.url, ...data.clients.map(c => c.cells[f.id].source)]),
      about: { '@type': 'Thing', name: f.label, description: inlinePlain(f.definition), url: f.url } },
    { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`, itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Tier list', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: 'Features', item: SITE + FEATURES_URL }, { '@type': 'ListItem', position: 3, name: f.label, item: url }] },
    faqLd(qa)] };
}

const mdCell = (data, k, cell) => (k === 'protocol' ? String(cell.value) : MARK[cell.value]);

const yamlString = v => JSON.stringify(String(v));
const frontmatter = meta => ['---', `title: ${yamlString(meta.title)}`, `description: ${yamlString(meta.description)}`, `canonical_url: ${SITE + meta.path}`, `last_updated: ${meta.modified}`, '---', '', ''].join('\n');

function homeMarkdown(data, faq, events) {
  const ranked = byRank(data);
  return [`# ${TITLE}`, '', `> ${data.clients.length} MCP clients ranked S to D on ${COLUMNS.length} checks, with a linked, dated source for every cell. Updated ${formatDate(data.as_of)}, rechecked every Monday. Maintained by StackOne. Data MIT licensed: ${SITE}/data.json`, '',
    ...changesMd(data, events),
    '## Tiers', '', ...TIERS.map(t => `- **${t}**: ${data.clients.filter(c => c.tier === t).map(c => `[${c.name}](${SITE + clientUrl(c)})`).join(', ') || 'none'}`), '',
    '## Every client', '', `| Client | Tier | ${COLUMNS.map(([, l]) => l).join(' | ')} |`, `|${' --- |'.repeat(COLUMNS.length + 2)}`,
    ...ranked.map(c => `| [${c.name}](${SITE + clientUrl(c)}) ([website](${encUrl(c.website)})) | ${c.tier} | ${COLUMNS.map(([k]) => `[${mdCell(data, k, c.cells[k])}](${c.cells[k].source} "checked ${c.cells[k].checked}")`).join(' | ')} |`), '',
    '## What each column means', '', ...data.features.map(f => `- **${f.id === 'protocol' ? f.label : `[${f.label}](${SITE + featureUrl(f.id)})`}**: ${inlinePlain(f.definition)} (${f.url})`), '',
    '## Questions', '', ...faq.flatMap(([q, a]) => [`### ${q}`, '', a, '']),
    `Source and methodology: ${REPO}`, ''].join('\n');
}

// The feature page's adoption numbers and its early and late list, as Markdown. The chart is these same dates
export function adoptionMarkdown(data, f) {
  const k = f.id, { n, y, p, list: dated, recent, first, after, mid } = adoptionStats(data, f), spec = f.spec_date ? String(f.spec_date) : null;
  const undated = undatedSupporters(data, k);
  const line = (e, i) => `${i + 1}. [${escText(e.c.name)}](${SITE + clientUrl(e.c)}) (${e.c.tier} tier${e.c.cells[k].value === 'p' ? ', partial' : ''}): ${[`${e.date}${e.s.version ? ` in ${escText(String(e.s.version))}` : ''}`, specGap(spec, e.date)].filter(Boolean).join(', ')} ([source](${encUrl(e.s.source)}))`;
  return ['## Adoption', '',
    `- Adoption: ${pct(y, n)} fully${p ? `, ${pct(p, n)} partly` : ''} (${y} and ${p} of ${n} clients).`,
    ...(dated.length ? [`- Last 3 months: ${recent} client${recent === 1 ? '' : 's'} shipped it.`] : []),
    ...(first ? [`- First to ship: ${escText(first.c.name)}, ${first.date}.`] : []),
    ...(mid !== null ? [`- After the spec: a median of ${mid} days, over ${after.length} clients.`] : []), '',
    ...(dated.length ? ['## In the order they shipped', '', `The first ${Math.ceil(dated.length / 3)} are the early adopters.`, '', ...dated.map(line), ''] : []),
    ...(undated.length ? [`## ${dated.length ? 'No release date yet' : 'Supports it, no release dates on the board'}`, '', list(undated.map(c => escText(c.name))) + '.', ''] : [])];
}

function featureMarkdown(data, f, qa, own) {
  const k = f.id, dir = SITE + featureUrl(k);
  const na = withValue(data, k, 'na').length;
  const row = c => { const cell = c.cells[k], s = cell.since; return `| [${c.name}](${SITE + clientUrl(c)}) | ${c.tier} | ${evidencePlain(cell.evidence).replace(/\|/g, '\\|')} | ${cell.source} | ${cell.checked} | ${s ? `${s.date}${s.version ? ` (${s.version})` : ''}` : ''} |`; };
  return [`# Which MCP clients support ${f.label}?`, '', `> ${featureAnswer(data, k, f.label)}`, '', inlinePlain(f.definition), '',
    `- Defined in: ${f.ref} (${f.url})`, ...(f.spec_date && f.spec_event ? [`- Spec: ${f.spec_event}, ${f.spec_date} (${f.spec_source ?? f.url})`] : []),
    `- ${countLine(data, k)}.${na ? ` It does not apply to ${na} terminal CLIs.` : ''}`, `- Follow this feature: ${dir}changelog.xml (Atom), ${dir}changelog.json (JSON)`, '',
    ...valueGroups(data, k).flatMap(([v, list]) => [`## ${VALUE_HEAD[v]} (${list.length})`, '',
      ...(list.length ? ['| Client | Tier | Evidence | Source | Checked | Shipped |', '| --- | --- | --- | --- | --- | --- |', ...list.map(row)] : [`No client fully supports ${f.label} yet.`]), '']),
    ...adoptionMarkdown(data, f),
    '## Changes', '', ...(own.length ? own.map(mdEvent) : ['No dated changes yet.']), '',
    ...qa.flatMap(([q, a]) => [`### ${q}`, '', a, '']), `Full scorecard: ${SITE}/`, ''].join('\n');
}

function clientMarkdown(data, c, qa) {
  return [`# ${c.name} MCP support`, '', `> ${summary(data, c)}`, '', `Tier: ${c.tier}. MCP bugs fixed: ${fixText(c.fix)}.${c.version_checked ? ` Version checked: ${c.version_checked}.` : ''}`, '',
    '| Check | Value | Evidence | Source | Checked |', '| --- | --- | --- | --- | --- |',
    ...COLUMNS.map(([k, l]) => { const cell = c.cells[k]; return `| ${l} | ${mdCell(data, k, cell)} | ${evidencePlain(cell.evidence).replace(/\|/g, '\\|')} | ${cell.source} | ${cell.checked} |`; }), '',
    ...qa.flatMap(([q, a]) => [`### ${q}`, '', a, '']), `Full scorecard: ${SITE}/`, ''].join('\n');
}

function llmsFull(data, events) {
  const faq = homeFaq(data, events);
  return [homeMarkdown(data, faq, events), ...byRank(data).map(c => clientMarkdown(data, c, clientFaq(data, c)))].join('\n---\n\n');
}

// Search engines and AI assistants may read, cite and learn from the data, which is MIT licensed
const ROBOTS = `User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;

// ---------- changelog: render/changelog.mjs builds the events; these draw them for the home page, its Markdown copy and the feeds

const kindFeed = k => `/changelog/${k}`;
const KIND_SUBTITLE = {
  client: 'MCP clients joining and leaving the board',
  support: 'MCP clients shipping a feature, and weekly rechecks that changed a cell',
  tier: 'MCP clients moving between tiers, with the reason for each move',
  rubric: 'Changes to the rules that set the tiers, with the reason for each',
  spec: 'MCP spec releases and the dates features entered the spec',
};
const eventUrl = e => (e.client?.slug ? SITE + `/clients/${e.client.slug}/` : e.source || `${SITE}/#changes`);
const eventId = e => crypto.createHash('sha256').update(`${e.date}|${e.key}`).digest('hex').slice(0, 16);

// over: past the first page of recent changes, hidden until the reader asks for more (style.css)
function eventLi(e, { over = false } = {}) {
  const who = e.client ? (e.client.slug ? `<a href="/clients/${attr(e.client.slug)}/">${esc(e.client.name)}</a> ` : `${esc(e.client.name)} `) : '';
  const src = e.source ? ` <a class="cl-src" href="${attr(e.source)}" rel="nofollow">source ↗</a>` : '';
  const today = e.kind === 'tier' && e.client?.slug ? `<p><a href="/clients/${attr(e.client.slug)}/">Why it is in its tier today</a></p>` : '';
  const why = e.detail?.length ? `<details class="cl-why"><summary>${e.kind === 'tier' ? 'Why' : 'More'}</summary>${e.detail.map(d => `<p>${esc(d)}</p>`).join('')}${today}</details>` : '';
  return `<li id="e-${eventId(e)}"${over ? ' class="over"' : ''} data-kind="${e.kind}"><time datetime="${e.date}">${esc(formatDate(e.date))}</time><span class="cl-k k-${e.kind}">${KIND_LABEL[e.kind]}</span><div class="cl-t">${who}${esc(e.text)}${src}${why}</div></li>`;
}

function changesSection(data, events) {
  const { recent, older } = splitRecent(events, String(data.as_of));
  const count = (list, k) => list.filter(e => e.kind === k).length;
  const tabs = [['all', 'All', recent.length], ...KINDS.map(([k, l]) => [k, l, count(recent, k)])];
  return `<section id="changes" class="wrap sec" data-f="all" data-page="${CHANGES_PAGE}"><div class="sec-hd"><h2>Recent changes</h2><p class="note">The last ${RECENT_DAYS} days to ${formatDate(data.as_of)}. Board changes carry the date of the weekly check, shipped features the date of their release note. Open an entry for the reason behind it.</p></div>
<p><a class="btn sm cl-play" href="#adoption" data-play><svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M3,1.5v11l9.5-5.5z"/></svg>Replay every release on the timeline</a></p>
<p class="note cl-feeds">Follow in a feed reader: <a href="/changelog.xml">everything</a>${KINDS.map(([k, l]) => ` · <a href="${kindFeed(k)}.xml">${esc(l.toLowerCase())}</a>`).join('')}. As JSON: <a href="/changelog.json">everything</a>${KINDS.map(([k, l]) => ` · <a href="${kindFeed(k)}.json">${esc(l.toLowerCase())}</a>`).join('')}.</p>
<div class="seg cl-tabs" role="group" aria-label="Show changes of one kind">${tabs.map(([k, l, n], i) => `<button type="button" data-cl="${k}" aria-pressed="${i === 0}">${esc(l)}<span class="n">${n}</span></button>`).join('')}</div>
${recent.length ? `<ol class="cl" id="cl-recent">${recent.map((e, i) => eventLi(e, { over: i >= CHANGES_PAGE })).join('')}</ol>` : ''}<p class="note cl-empty"${recent.length ? ' hidden' : ''}>Nothing like this in the last ${RECENT_DAYS} days.</p>
${recent.length > CHANGES_PAGE ? `<a class="btn sm cl-load" href="#cl-recent"><span class="cl-load-t">Show all</span><span class="n">${recent.length}</span></a>` : ''}
${older.length ? `<details class="cl-more"><summary>Show <span class="cl-n">${older.length}</span> older change${older.length === 1 ? '' : 's'}</summary><ol class="cl">${older.map(e => eventLi(e)).join('')}</ol></details>` : ''}</section>`;
}

const mdEvent = e => `- ${e.date} · ${KIND_LABEL[e.kind]} · ${e.client?.slug ? `[${escText(e.client.name)}](${SITE}/clients/${e.client.slug}/) ${escText(e.text)}` : escText(plainEvent(e))}${e.source ? ` ([source](${encUrl(e.source)}))` : ''}${(e.detail || []).map(d => `\n  - ${escText(d)}`).join('')}`;

function changesMd(data, events) {
  const { recent } = splitRecent(events, String(data.as_of));
  return ['## Recent changes', '', `The last ${RECENT_DAYS} days to ${formatDate(data.as_of)}. Every change, older ones included: ${SITE}/changelog.json (Atom: ${SITE}/changelog.xml)`, '',
    ...(recent.length ? recent.map(mdEvent) : [`No changes in the last ${RECENT_DAYS} days.`]), ''];
}

// The site feed, or with extra fields ({ feature, label, url }) the feed of one feature
function changelogJson(data, events, extra = {}) {
  return { as_of: String(data.as_of), ...extra, recent_days: RECENT_DAYS, kinds: Object.fromEntries(KINDS), events: events.map(e => ({ date: e.date, kind: e.kind, client: e.client?.slug ?? null, client_name: e.client?.name ?? null, title: plainEvent(e), detail: e.detail ?? [], url: eventUrl(e), source: e.source })) };
}

const SITE_FEED = { self: `${SITE}/changelog.xml`, alternate: `${SITE}/#changes`, title: `${TITLE}: changes`, subtitle: 'MCP clients joining the board, features shipped, tier moves and spec releases' };

function atom(data, events, feed = SITE_FEED) {
  const list = events.slice(0, 100);
  const updated = `${data.as_of}T00:00:00Z`;
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>${attr(feed.title)}</title><subtitle>${attr(feed.subtitle)}</subtitle>
<link rel="self" href="${attr(feed.self)}"/><link rel="alternate" type="text/html" href="${attr(feed.alternate)}"/><id>${attr(feed.self)}</id><updated>${updated}</updated><author><name>StackOne</name><uri>${SO}</uri></author>
${list.map(e => `<entry><id>${SITE}/changelog#${eventId(e)}</id><title>${attr(`${KIND_LABEL[e.kind]}: ${plainEvent(e)}`)}</title><link href="${attr(eventUrl(e))}"/><updated>${e.date}T00:00:00Z</updated><category term="${e.kind}"/><summary>${attr([`${plainEvent(e)}.`, ...(e.detail || []), e.source && `Source: ${e.source}`].filter(Boolean).join(' '))}</summary></entry>`).join('\n')}
</feed>
`;
}

// ---------- machine-readable copies

function publicData(data) {
  return {
    as_of: String(data.as_of),
    spec_versions: data.spec_versions.map(String),
    source: REPO,
    features: data.features.map(({ id, label, definition, ref, url, kind }) => ({ id, label, definition, ref, url, kind: kind || 'spec' })),
    clients: data.clients.map(c => ({
      slug: c.slug, name: c.name, group: c.group, tier: c.tier, url: SITE + clientUrl(c), website: c.website ?? null, logo: `${SITE}/assets/logos/${c.logo}`, version_checked: c.version_checked ?? null,
      mcp_bugs_fixed: c.fix, mcp_bugs_fixed_text: fixText(c.fix),
      cells: Object.fromEntries(COLUMNS.map(([k]) => {
        const { value, method, source, evidence, summary, checked, label, quality, fallback, since } = c.cells[k];
        return [k, { value: String(value), method, source, ...(summary && { summary }), evidence, evidence_text: evidencePlain(evidence), checked: String(checked), ...(label && { label }), ...(quality && { quality }), ...(fallback && { fallback }), ...(since && { since: { ...since, date: String(since.date) } }) }];
      })),
    })),
  };
}

function llms(data) {
  return [`# ${TITLE}`, '', `> Which MCP clients support which parts of the Model Context Protocol, with a linked source for every cell. As of ${data.as_of}. Maintained by StackOne.`, '',
    `Full data as JSON: ${SITE}/data.json`, `Read-only MCP server (Streamable HTTP, no sign-in) with the tools list_features, find_clients, get_client and compare_clients: ${SITE}/mcp`, `Every change, dated: ${SITE}/changelog.json (Atom: ${SITE}/changelog.xml)`, `Every page with its Markdown copy: ${SITE}/sitemap.md`, `Source and methodology: ${REPO}`, '', '## Clients', '', 'Best first: S tier to D tier, each with its Markdown copy.', '',
    ...byRank(data).map(c => `- [${c.name}](${SITE + clientUrl(c)}index.md): ${c.tier} tier, ${supportLine(c)} features`), '',
    '## Features', '', `One page per feature, every client's cell with its evidence, and a feed of its changes. All of them on one page: ${SITE + FEATURES_URL}index.md`, '',
    ...FEATURES.map(([k, l]) => `- [${l}](${SITE + featureUrl(k)}index.md): ${countLine(data, k)}. Feed: ${SITE + featureUrl(k)}changelog.xml`), '',
    '## Optional', '', `- [llms-full.txt](${SITE}/llms-full.txt): every page in one file`, `- [data.json](${SITE}/data.json): every cell with its source, evidence and checked date`, `- [sitemap.md](${SITE}/sitemap.md): every page and its Markdown copy`, ''].join('\n');
}

// The sitemap for agents: every page, its Markdown copy and when it last changed
function sitemapMd(data) {
  const row = (name, u) => `- [${name}](${SITE + u}) ([Markdown](${SITE + u}index.md))`;
  return [`# ${TITLE}: sitemap`, '', `Last updated ${data.as_of}.`, '', row('Tier list', '/'), '', '## Clients', '',
    ...byRank(data).map(c => row(`${c.name}, ${c.tier} tier`, clientUrl(c))), '', '## Features', '', row('Every feature', FEATURES_URL),
    ...FEATURES.map(([k, l]) => `${row(l, featureUrl(k))} ([Atom](${SITE + featureUrl(k)}changelog.xml), [JSON](${SITE + featureUrl(k)}changelog.json))`), '', '## Data', '',
    `- [data.json](${SITE}/data.json)`, `- [changelog.json](${SITE}/changelog.json)`, `- [llms-full.txt](${SITE}/llms-full.txt)`, ''].join('\n');
}

function sitemap(data, events) {
  // Each page's own lastmod, so a crawler can tell which pages really changed
  const urls = [['/', String(data.as_of)], ...data.clients.map(c => [clientUrl(c), clientModified(c, events)]), [FEATURES_URL, featuresModified(data, events)], ...FEATURES.map(([k]) => [featureUrl(k), featureModified(data, k, events)])];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d]) => `<url><loc>${SITE + u}</loc><lastmod>${d}</lastmod></url>`).join('\n')}\n</urlset>\n`;
}

// ---------- share cards (1200x630): `npm run build` draws them into assets/og/ with Chrome and commits them

const MARK_URI = `data:image/svg+xml;base64,${fs.readFileSync(ROOT + 'assets/mark.svg').toString('base64')}`;
// StackOne dark canvas: warm grey with a soft vignette, brand faces, tier colours as the one bright element
const cardCss = `*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;color:#F4F2F0;font-family:Geist,system-ui,sans-serif;padding:56px 64px;position:relative;overflow:hidden;background:radial-gradient(85% 75% at 50% 35%,#3B3B3B 0%,#2B2B2B 100%)}
h1,.brand,.tier,.t{font-family:'Stack Sans Text',Geist,sans-serif;font-weight:500}.mono{font-family:'Geist Mono',monospace}
.brand{display:flex;align-items:center;gap:14px;font-size:26px}.brand img{width:44px;height:44px}
.so{position:absolute;right:64px;bottom:52px;height:22px}.foot{position:absolute;left:64px;bottom:50px;font-size:22px;color:#A19F9E}
.lg{background:#fff;border-radius:16px;display:flex;align-items:center;justify-content:center;overflow:hidden;flex:none}.lg img{width:70%;height:70%;object-fit:contain}
.dots{display:flex;gap:10px}.dots i{width:22px;height:22px;border-radius:8.8px;background:#4A4A4A}.dots i.y{background:#76D6AE}.dots i.p{background:#E1BF92}`;
const brand = `<div class="brand"><img src="${MARK_URI}" alt="">${TITLE}</div>`;
const cardFoot = data => `<div class="foot mono">${new URL(SITE).host} · ${formatDate(data.as_of)}</div><img class="so" src="${logo('stackone-white.svg')}" alt="StackOne">`;

function indexCard(data) {
  const rows = TIERS.map(t => `<div class="t" style="background:${TIER_COLOR[t]}">${t}</div><div class="r">${data.clients.filter(c => c.tier === t).map(c => `<div class="lg"><img src="${logo(c.logo)}"></div>`).join('')}</div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>${cardCss}
h1{font-size:46px;line-height:1.1;letter-spacing:-.5px;margin:28px 0 24px;max-width:720px}.b{display:grid;grid-template-columns:56px minmax(0,1fr);gap:6px;width:720px}
.t{color:#222121;font-size:28px;display:flex;align-items:center;justify-content:center;height:46px;border-radius:10px}.r{background:#242424;border-radius:10px;display:flex;gap:4px;align-items:center;padding:0 8px;min-width:0}.r .lg{flex:0 1 36px;min-width:0;aspect-ratio:1;border-radius:9px}
.side{position:absolute;right:64px;top:176px;width:320px;display:grid;gap:28px}.side b{display:block;font-size:56px;font-weight:500;line-height:1}.side span{color:#A19F9E;font-size:22px}
</style></head><body>${brand}<h1>Which MCP clients actually support MCP?</h1><div class="b">${rows}</div>
<div class="side"><div><b class="mono">${data.clients.length}</b><span>clients ranked S to D</span></div><div><b class="mono">${COLUMNS.length}</b><span>checks, each with a dated source</span></div></div>
${cardFoot(data)}</body></html>`;
}

function clientCard(data, c) {
  const { y, p } = counts(c);
  const g = protocolGrade(c.cells.protocol.value, data.spec_versions);
  return `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>${cardCss}
.h{display:flex;align-items:center;gap:32px;margin-top:52px}.h .lg{width:132px;height:132px;border-radius:30px}
h1{font-size:76px;line-height:1.05;letter-spacing:-1px;max-width:600px}.tier{position:absolute;right:64px;top:124px;width:220px;height:220px;color:#222121;font-size:150px;display:flex;align-items:center;justify-content:center;border-radius:28px}
.stats{display:flex;gap:56px;margin-top:48px}.stats b{display:block;font-size:44px;font-weight:500}.stats span{display:block;font-size:22px;color:#A19F9E;margin-top:6px}.dots{margin-top:36px}
</style></head><body>${brand}<div class="h"><div class="lg"><img src="${logo(c.logo)}"></div><h1>${esc(c.name)}</h1></div>
<div class="tier" style="background:${TIER_COLOR[c.tier]}">${c.tier}</div>
<div class="stats"><div><b class="mono">${y}/${FEATURES.length}</b><span>features supported</span></div>${p ? `<div><b class="mono">${p}</b><span>partly</span></div>` : ''}<div><b class="mono">${g === 'x' ? 'n/a' : esc(c.cells.protocol.value)}</b><span>${g === 'x' ? 'spec version not published' : `spec version, ${GRADE[g]}`}</span></div></div>
<div class="dots">${FEATURES.map(([k]) => `<i class="${c.cells[k].value}"></i>`).join('')}</div>
${cardFoot(data)}</body></html>`;
}

// [name, html] for every share card, drawn to assets/og/<name>.png
export const shareCards = data => [['index', indexCard(data)], ...data.clients.map(c => [c.slug, clientCard(data, c)])];

const JS = fs.readFileSync(ROOT + 'render/site/app.js', 'utf8');

// Tier colours come from images.mjs so the site, the charts and the badges always agree
const CSS = `:root{${TIERS.map(t => `--t-${t}:${TIER_COLOR[t]}`).join(';')}}\n` + fs.readFileSync(ROOT + 'render/site/style.css', 'utf8');
// Cache buster for the two files, so a deploy never pairs new HTML with a cached old script or stylesheet
const VERSION = crypto.createHash('sha256').update(CSS + JS).digest('hex').slice(0, 10);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = buildSite(ROOT + 'dist');
  console.log(`wrote dist/: ${r.pages} pages, ${r.changes} changes in the last ${RECENT_DAYS} days`);
}
