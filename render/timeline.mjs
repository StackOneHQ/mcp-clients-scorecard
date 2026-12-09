// The interactive adoption timeline on the home page: two SVG charts drawn on the server from the `since` dates, so they
// read without JS. Every point is a link to its client with a <title> for a hover label; app.js adds the rich tooltip,
// the feature highlight and the time scrubber on top. The README keeps the static PNGs from render/images.mjs.
import { COLUMNS, TIERS, formatDate } from './data.mjs';
import { esc, attr } from './images.mjs';

// Live tool lists has been in the spec since its first release, so it has no since dates (render/history.mjs)
const FEATURES = COLUMNS.filter(([k]) => k !== 'protocol' && k !== 'list_changed');
// One hue per feature; the first eight match the README charts
const HUES = ['#76D6AE', '#60A5FA', '#FBBF24', '#F87171', '#C084FC', '#F5F5F5', '#A3E635', '#FB923C', '#F472B6', '#2DD4BF'];
const hue = i => HUES[i % HUES.length];
const DAY = 864e5;
const day = d => Date.parse(`${d}T00:00:00Z`);

// Every dated release that shipped a feature, oldest first, plus the supported cells no release dates
function releases(data) {
  const out = [];
  let undated = 0;
  for (const c of data.clients) {
    FEATURES.forEach(([k, label], f) => {
      const cell = c.cells[k];
      if (cell.value !== 'y' && cell.value !== 'p') return;
      if (!cell.since) { undated++; return; }
      out.push({ c, k, f, label, date: String(cell.since.date), version: cell.since.version ?? null, partial: cell.value === 'p' });
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.f - b.f || a.c.name.localeCompare(b.c.name));
  return { list: out, undated };
}

const say = r => `${r.c.name} shipped ${r.label}${r.partial ? ' (partly)' : ''}${r.version ? ` in ${r.version}` : ''}, ${formatDate(r.date)}`;

// What an announcement card shows: app.js builds the same card from these fields as the date passes each release
const cardOf = r => ({ logo: r.c.logo, who: r.c.name, what: r.label, f: r.k, hue: hue(r.f), partly: r.partial, note: [r.version, formatDate(r.date)].filter(Boolean).join(' · ') });
const specCard = f => ({ who: 'MCP spec', what: f.label, f: f.id, hue: hue(FEATURES.findIndex(([k]) => k === f.id)), note: `${f.spec_event ?? 'entered the MCP spec'} · ${formatDate(String(f.spec_date))}` });
const card = c => `<li class="tl-card${c.logo ? '' : ' spec'}" data-f="${attr(c.f)}">${c.logo ? `<img src="/assets/logos/${attr(c.logo)}" alt="" width="28" height="28">` : `<svg width="28" height="28" aria-hidden="true"><path d="M7,9h14l-7,12z" fill="${c.hue}"/></svg>`}<span><b>${esc(c.who)}</b> ${c.logo ? 'shipped' : 'added'} <em><svg width="10" height="10" aria-hidden="true"><rect width="10" height="10" rx="3" fill="${c.hue}"/></svg>${esc(c.what)}</em>${c.partly ? ' (partly)' : ''}<small>${esc(c.note)}</small></span></li>`;

// The time axis: from two weeks before the first release to as_of, with a tick on the first of every few months
function axis(data, list, x0, x1) {
  // The axis opens before the earliest release or spec date, so every marker has room
  const firsts = [...list.map(r => day(r.date)), ...data.features.filter(f => f.spec_date && FEATURES.some(([k]) => k === f.id)).map(f => day(String(f.spec_date)))];
  const start = (firsts.length ? Math.min(...firsts) : day(String(data.as_of)) - 16 * DAY) - 14 * DAY;
  const end = day(String(data.as_of));
  const x = t => x0 + ((t - start) / Math.max(DAY, end - start)) * (x1 - x0);
  const months = Math.round((end - start) / (30 * DAY));
  const every = months > 18 ? 3 : months > 8 ? 2 : 1;
  const ticks = [];
  const d = new Date(start);
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  for (; d.getTime() <= end; d.setUTCMonth(d.getUTCMonth() + every)) ticks.push(d.getTime());
  return { start, end, x, days: Math.round((end - start) / DAY), ticks };
}

// The scrubber's date line, resting on today. data-l and data-r are the plot's edges, which app.js maps the date onto
const cursor = (l, r, y1, y2) => `<line class="tl-cursor" data-l="${l}" data-r="${r}" x1="${r}" x2="${r}" y1="${y1}" y2="${y2}"/>`;

const bar = (data, ax, latest, what) => `<div class="tl-bar"><div><p class="tl-date" aria-live="polite">${formatDate(String(data.as_of))}</p><p class="tl-now">${latest ? `Latest: ${esc(say(latest))}` : ''}</p></div><div class="tl-ctl"><button type="button" class="tl-play" aria-pressed="false"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path class="tl-i-play" d="M3,1.5v11l9.5-5.5z"/><path class="tl-i-pause" d="M3,1.5h3v11h-3zM8,1.5h3v11h-3z"/></svg><span>Play</span></button><label class="tl-range"><span>Or drag through time</span><input type="range" min="0" max="${ax.days}" value="${ax.days}" aria-label="Date shown on ${attr(what)}"></label></div></div>`;

const tickLabel = t => new Date(t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const t0 = (ax, date) => Math.round((day(date) - ax.start) / DAY);

// Chart 1: how many clients support each feature over time, one step line per feature
function adoptionSvg(data, list, ax, W, H, P) {
  const counts = FEATURES.map(([k]) => list.filter(r => r.k === k).length);
  const top = Math.max(2, Math.ceil(Math.max(...counts) / 2) * 2);
  const y = v => P.t + (H - P.t - P.b) * (1 - v / top);
  let grid = '';
  for (let v = 0; v <= top; v += top > 10 ? 2 : 1) grid += `<line class="tl-grid" x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}"/><text class="tl-ax" x="${P.l - 12}" y="${y(v) + 5}" text-anchor="end">${v}</text>`;
  grid += ax.ticks.map((t, i) => `<line class="tl-grid" x1="${ax.x(t)}" x2="${ax.x(t)}" y1="${P.t}" y2="${H - P.b}"/><text class="tl-ax${i % 2 ? ' tl-odd' : ''}" x="${ax.x(t)}" y="${H - P.b + 28}" text-anchor="middle">${tickLabel(t)}</text>`).join('');
  // The spec date of each feature, marked on the axis
  const spec = data.features.filter(f => f.spec_date && day(String(f.spec_date)) >= ax.start).map(f => {
    const i = FEATURES.findIndex(([k]) => k === f.id), X = ax.x(day(String(f.spec_date)));
    return i < 0 ? '' : `<g class="tl-spec" data-f="${f.id}" data-t="${t0(ax, String(f.spec_date))}" data-card="${attr(JSON.stringify(specCard(f)))}"><title>${esc(`${f.label}: ${f.spec_event ?? 'entered the MCP spec'}, ${formatDate(String(f.spec_date))}`)}</title><line x1="${X}" x2="${X}" y1="${P.t}" y2="${H - P.b}" stroke="${hue(i)}"/><path d="M${X - 6},${H - P.b + 2}h12l-6,9z" fill="${hue(i)}"/></g>`;
  }).join('');
  const lines = FEATURES.map(([k], i) => {
    const own = list.filter(r => r.k === k);
    let d = `M${P.l},${y(0)}`, n = 0;
    for (const r of own) d += `H${ax.x(day(r.date))}V${y(++n)}`;
    d += `H${W - P.r}`;
    return `<path class="tl-line" data-f="${k}" d="${d}" stroke="${hue(i)}"/>`;
  }).join('');
  const seen = Object.fromEntries(FEATURES.map(([k]) => [k, 0]));
  const dots = list.map(r => {
    const X = ax.x(day(r.date)), Y = y(++seen[r.k]);
    return `<a class="tl-pt" href="/clients/${attr(r.c.slug)}/" data-f="${r.k}" data-t="${t0(ax, r.date)}" data-tip="${attr(say(r))}" data-logo="${attr(r.c.logo)}" data-card="${attr(JSON.stringify(cardOf(r)))}"><title>${esc(say(r))}</title><circle cx="${X}" cy="${Y}" r="7" fill="${hue(r.f)}"/></a>`;
  }).join('');
  return `<svg class="tl-svg" viewBox="0 0 ${W} ${H}" role="group" aria-labelledby="tl-a-t"><title id="tl-a-t">How many MCP clients support each feature over time, from dated releases</title>
<defs><clipPath id="tl-clip"><rect class="tl-clip" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>
${grid}${spec}<g class="tl-ghost" aria-hidden="true">${lines}</g><g clip-path="url(#tl-clip)">${lines}</g>${cursor(P.l, W - P.r, P.t - 8, H - P.b)}${dots}</svg>`;
}

// Chart 2: one row per client, one dot per feature at the release that shipped it
function clientsSvg(data, list, ax, W, P) {
  const rows = [...new Set(list.map(r => r.c))]
    .sort((a, b) => list.filter(r => r.c === b).length - list.filter(r => r.c === a).length || TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.name.localeCompare(b.name));
  const RH = 30, H = P.t + rows.length * RH + P.b;
  const grid = ax.ticks.map((t, i) => `<line class="tl-grid" x1="${ax.x(t)}" x2="${ax.x(t)}" y1="${P.t - 8}" y2="${H - P.b}"/><text class="tl-ax${i % 2 ? ' tl-odd' : ''}" x="${ax.x(t)}" y="${H - P.b + 26}" text-anchor="middle">${tickLabel(t)}</text>`).join('');
  const body = rows.map((c, i) => {
    const Y = P.t + i * RH + RH / 2;
    const own = list.filter(r => r.c === c);
    // Releases on the same day sit side by side, centred on that day
    const byDay = {};
    for (const r of own) (byDay[r.date] ??= []).push(r);
    const dots = Object.values(byDay).flatMap(same => same.map((r, j) => {
      const X = ax.x(day(r.date)) + (j - (same.length - 1) / 2) * 13;
      return `<a class="tl-pt" href="/clients/${attr(c.slug)}/" data-f="${r.k}" data-t="${t0(ax, r.date)}" data-tip="${attr(say(r))}" data-logo="${attr(c.logo)}"><title>${esc(say(r))}</title><circle cx="${X}" cy="${Y}" r="6" fill="${hue(r.f)}"/></a>`;
    })).join('');
    return `<g class="tl-row"><line class="tl-rule" x1="${P.l}" x2="${W - P.r}" y1="${Y}" y2="${Y}"/><a href="/clients/${attr(c.slug)}/"><image href="/assets/logos/${attr(c.logo)}" x="8" y="${Y - 10}" width="20" height="20"/><text class="tl-name" x="36" y="${Y + 5}">${esc(c.name)}</text><text class="tl-tier t-${c.tier}" x="${P.l - 14}" y="${Y + 5}" text-anchor="end">${c.tier}</text></a>${dots}</g>`;
  }).join('');
  return `<svg class="tl-svg" viewBox="0 0 ${W} ${H}" role="group" aria-labelledby="tl-b-t"><title id="tl-b-t">Which feature each MCP client shipped, and when</title>${grid}${body}${cursor(P.l, W - P.r, P.t - 8, H - P.b)}</svg>`;
}

// The spec milestones on the axis and the releases, oldest first: what the announcement feed plays through
const milestones = (data, list) => [...data.features.filter(f => f.spec_date && FEATURES.some(([k]) => k === f.id)).map(f => ({ date: String(f.spec_date), c: specCard(f) })), ...list.map(r => ({ date: r.date, c: cardOf(r) }))]
  .sort((a, b) => a.date.localeCompare(b.date));
// The feed as the server draws it: the latest four as of today, newest first
const feed = (data, list, label) => `<ol class="tl-news" aria-label="${attr(label)}">${milestones(data, list).slice(-4).reverse().map(n => card(n.c)).join('')}</ol>`;
const stage = (ax, scrolly, body) => `<div class="tl"${scrolly ? ' data-scrolly' : ''} data-days="${ax.days}" data-start="${new Date(ax.start).toISOString().slice(0, 10)}"><div class="tl-stage">${body}</div></div>`;

export function timelineSection(data, featureUrl) {
  const { list, undated } = releases(data);
  const W = 1200, P = { l: 56, r: 24, t: 24, b: 44 };
  const ax = axis(data, list, P.l, W - P.r);
  const PB = { l: 230, r: 24, t: 20, b: 40 };
  const axB = axis(data, list, PB.l, W - PB.r);
  const legend = FEATURES.map(([k, label], i) => `<li><a href="${featureUrl(k)}" data-f="${k}"><svg width="14" height="14" aria-hidden="true"><rect width="14" height="14" rx="4" fill="${hue(i)}"/></svg>${esc(label)}<b class="tl-n">${list.filter(r => r.k === k).length}</b></a></li>`).join('');
  return `<section id="adoption" class="wrap sec tl-sec"><div class="sec-hd"><h2>Adoption over time</h2><p class="note">Every point is a client release that shipped a feature, dated by its release note. Press play, drag the slider or, on a wide screen, keep scrolling: each release pops up as the date reaches it. Hover a point for its release, and click or tap it to open the client. Triangles on the axis mark each feature's spec milestone.${undated ? ` ${undated} supported cells have no release date yet, so they are not placed.` : ''}</p></div>
${stage(ax, true, `${bar(data, ax, list.at(-1), 'the adoption charts')}
<ul class="tl-legend">${legend}</ul>
<div class="tl-a">${feed(data, list, 'Latest releases on the chart')}${adoptionSvg(data, list, ax, W, 520, P)}</div>`)}
<h3 class="tl-h">Client by client</h3>
<div class="tl-b">${clientsSvg(data, list, axB, W, PB)}</div>
<div class="tl-tip" hidden></div></section>`;
}

// One client's road to today: a lane per feature that lights up in the feature's colour from the release that shipped
// it, the feature's spec milestone marked on its lane, and the same Play button and announcement feed as the home page
export function clientTimeline(data, c, featureUrl) {
  const list = releases({ ...data, clients: [c] }).list;
  if (!list.length) return '';
  const W = 1200, P = { l: 150, r: 270, t: 16, b: 40 }, RH = 40;
  const ax = axis(data, list, P.l, W - P.r);
  const H = P.t + FEATURES.length * RH + P.b;
  const grid = ax.ticks.map((t, i) => `<line class="tl-grid" x1="${ax.x(t)}" x2="${ax.x(t)}" y1="${P.t}" y2="${H - P.b}"/><text class="tl-ax${i % 2 ? ' tl-odd' : ''}" x="${ax.x(t)}" y="${H - P.b + 26}" text-anchor="middle">${tickLabel(t)}</text>`).join('');
  const lanes = FEATURES.map(([k, label], i) => {
    const Y = P.t + i * RH + RH / 2, cell = c.cells[k], r = list.find(x => x.k === k), f = data.features.find(x => x.id === k);
    const status = r ? [r.partial ? 'partly' : '', r.version, formatDate(r.date)].filter(Boolean).join(' · ') : { y: 'yes, release not dated', p: 'partly, release not dated', n: 'not yet', na: 'not applicable' }[cell.value];
    const spec = f.spec_date && day(String(f.spec_date)) >= ax.start ? `<g class="tl-spec" data-f="${k}" data-t="${t0(ax, String(f.spec_date))}" data-card="${attr(JSON.stringify(specCard(f)))}"><title>${esc(`${label}: ${f.spec_event ?? 'entered the MCP spec'}, ${formatDate(String(f.spec_date))}`)}</title><path d="M${ax.x(day(String(f.spec_date))) - 6},${Y - 16}h12l-6,9z" fill="${hue(i)}"/></g>` : '';
    const lit = r ? `<path class="tl-line" data-f="${k}" d="M${ax.x(day(r.date))},${Y}H${W - P.r}" stroke="${hue(i)}"${r.partial ? ' stroke-dasharray="10 6"' : ''}/>` : '';
    const dot = r ? `<a class="tl-pt" href="${featureUrl(k)}" data-f="${k}" data-t="${t0(ax, r.date)}" data-tip="${attr(say(r))}" data-logo="${attr(c.logo)}" data-card="${attr(JSON.stringify(cardOf(r)))}"><title>${esc(say(r))}</title><circle cx="${ax.x(day(r.date))}" cy="${Y}" r="8" fill="${hue(i)}"/></a>` : '';
    return `<g class="tl-lane${r ? '' : ` v-${cell.value}`}" data-f="${k}"${r ? ` data-t="${t0(ax, r.date)}"` : ''}><a href="${featureUrl(k)}"><text class="tl-name" x="12" y="${Y + 5}">${esc(label)}</text></a><line class="tl-rule" x1="${P.l}" x2="${W - P.r}" y1="${Y}" y2="${Y}"/>${spec}<g clip-path="url(#tl-clip)">${lit}</g>${dot}<text class="tl-st" x="${W - P.r + 16}" y="${Y + 5}">${esc(status)}</text></g>`;
  }).join('');
  const svg = `<svg class="tl-svg" viewBox="0 0 ${W} ${H}" role="group" aria-labelledby="tl-c-t"><title id="tl-c-t">${esc(`When ${c.name} shipped each MCP feature`)}</title>
<defs><clipPath id="tl-clip"><rect class="tl-clip" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>${grid}${lanes}${cursor(P.l, W - P.r, P.t - 8, H - P.b)}</svg>`;
  return `<section id="timeline" class="tl-sec tl-client"><h2 class="checks-hd">How ${esc(c.name)} got here</h2><p class="note">${list.length} dated release${list.length === 1 ? '' : 's'} that shipped a feature. Press play or drag the slider: each lane lights up when the release that shipped it comes out, and each triangle marks when the feature reached the spec. A dashed lane is partial support.</p>
${stage(ax, false, `${bar(data, ax, list.at(-1), `${c.name}'s timeline`)}
<div class="tl-a">${feed(data, list, `${c.name}'s latest releases`)}${svg}</div>`)}
<div class="tl-tip" hidden></div></section>`;
}
