// The interactive adoption timeline on the home page: two SVG charts drawn on the server from the `since` dates, so they
// read without JS. Every point is a link to its client with a <title> for a hover label; app.js adds the rich tooltip,
// the feature highlight and the time scrubber on top. The README keeps the static PNGs from render/images.mjs.
import { COLUMNS, TIERS, SCORED, baseScore, featureScore, overdueOff, formatDate } from './data.mjs';
import { esc, attr } from './images.mjs';
import { fi } from './icons.mjs';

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

// A feature's icon (render/icons.mjs) drawn in its hue, as on the legend and the cards
const icon = (k, color) => fi(attr(k), 'fi', ` color="${attr(color)}"`);

// What an announcement card shows: app.js builds the same card from these fields as the date passes each release
const cardOf = r => ({ logo: r.c.logo, who: r.c.name, what: r.label, f: r.k, hue: hue(r.f), partly: r.partial, note: [r.version, formatDate(r.date)].filter(Boolean).join(' · ') });
const specCard = f => ({ who: 'MCP spec', what: f.label, f: f.id, hue: hue(FEATURES.findIndex(([k]) => k === f.id)), note: `${f.spec_event ?? 'entered the MCP spec'} · ${formatDate(String(f.spec_date))}` });
const card = c => `<li class="tl-card${c.logo ? '' : ' spec'}" data-f="${attr(c.f)}">${c.logo ? `<img src="/assets/logos/${attr(c.logo)}" alt="" width="28" height="28">` : `<svg width="28" height="28" aria-hidden="true"><path d="M7,9h14l-7,12z" fill="${c.hue}"/></svg>`}<span><b>${esc(c.who)}</b> ${c.logo ? 'shipped' : 'added'} <em>${icon(c.f, c.hue)}${esc(c.what)}</em>${c.partly ? ' (partly)' : ''}<small>${esc(c.note)}</small></span></li>`;

// The time axis: from two weeks before the first release to as_of, with a tick on the first of every few months
function axis(data, list, x0, x1, specs = data.features.filter(f => f.spec_date && FEATURES.some(([k]) => k === f.id)).map(f => String(f.spec_date))) {
  // The axis opens before the earliest release or spec date, so every marker has room
  const firsts = [...list.map(r => day(r.date)), ...specs.map(day)];
  const start = (firsts.length ? Math.min(...firsts) : day(String(data.as_of)) - 16 * DAY) - 14 * DAY;
  const end = day(String(data.as_of));
  const x = t => x0 + ((t - start) / Math.max(DAY, end - start)) * (x1 - x0);
  const months = Math.round((end - start) / (30 * DAY));
  const every = months > 18 ? 3 : months > 8 ? 2 : 1;
  const ticks = [];
  const d = new Date(start);
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  const all = [];
  for (let i = 0; d.getTime() <= end; d.setUTCMonth(d.getUTCMonth() + 1), i++) {
    all.push(d.getTime());
    if (i % every === 0) ticks.push(d.getTime());
  }
  return { start, end, x, days: Math.round((end - start) / DAY), ticks, months: all };
}

// Marks closer than `gap` spread evenly around the mean of their dates, in order and within [lo, hi]. app.js has a copy
// for the zoomed periods
export function spread(xs, gap, lo, hi) {
  const first = r => Math.min(hi - (r.n - 1) * gap, Math.max(lo, r.sum / r.n - ((r.n - 1) * gap) / 2));
  const runs = [];
  for (const x of xs) {
    let run = { n: 1, sum: x };
    while (runs.length && first(run) - first(runs.at(-1)) - (runs.at(-1).n - 1) * gap < gap) {
      const prev = runs.pop();
      run = { n: prev.n + run.n, sum: prev.sum + run.sum };
    }
    runs.push(run);
  }
  return runs.flatMap(r => Array.from({ length: r.n }, (_, i) => +(first(r) + i * gap).toFixed(1)));
}

// The scrubber's date line, resting on today. data-l and data-r are the plot's edges, which app.js maps the date onto
const cursor = (l, r, y1, y2) => `<line class="tl-cursor" data-l="${l}" data-r="${r}" x1="${r}" x2="${r}" y1="${y1}" y2="${y2}"/>`;

const bar = (data, ax, latest, what, zoom = '') => `<div class="tl-bar"><div><p class="tl-date" aria-live="polite">${formatDate(String(data.as_of))}</p><p class="tl-now">${latest ? `Latest: ${esc(say(latest))}` : ''}</p></div><div class="tl-ctl"><button type="button" class="tl-play" aria-pressed="false"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path class="tl-i-play" d="M3,1.5v11l9.5-5.5z"/><path class="tl-i-pause" d="M3,1.5h3v11h-3zM8,1.5h3v11h-3z"/></svg><span>Play</span></button><label class="tl-range"><span>Or drag through time</span><input type="range" min="0" max="${ax.days}" value="${ax.days}" aria-label="Date shown on ${attr(what)}"></label>${zoom}</div></div>`;

const tickLabel = t => new Date(t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const t0 = (ax, date) => Math.round((day(date) - ax.start) / DAY);

// The home charts carry a tick for every month, so app.js can space them again for a shorter period; without JS only
// the full range's ticks show
function monthGrid(ax, y1, y2, ty) {
  let n = 0;
  return ax.months.map(t => {
    const on = ax.ticks.includes(t), X = ax.x(t);
    return `<g class="tl-tk${on ? '' : ' tl-off'}" data-t="${Math.round((t - ax.start) / DAY)}"><line class="tl-grid" x1="${X}" x2="${X}" y1="${y1}" y2="${y2}"/><text class="tl-ax${on && n++ % 2 ? ' tl-odd' : ''}" x="${X}" y="${ty}" text-anchor="middle">${tickLabel(t)}</text></g>`;
  }).join('');
}

// The periods the home timeline zooms to, each from the first of a month to today. The current year joins once it is
// longer than the last six months
function periods(data, ax) {
  const [y, m] = String(data.as_of).split('-').map(Number);
  const ago = n => { const d = new Date(Date.UTC(y, m - 1 - n, 1)); return d.toISOString().slice(0, 7); };
  const year = `${y}-01`;
  return [['All', ''], ...[[String(y), year], ['Last 6 months', ago(6)], ['Last 3 months', ago(3)]].filter(([, f]) => day(`${f}-01`) > ax.start && (f !== year || year < ago(6)))];
}

// Chart 1: how many clients support each feature over time, one step line per feature
function adoptionSvg(data, list, ax, W, H, P) {
  const counts = FEATURES.map(([k]) => list.filter(r => r.k === k).length);
  const top = Math.max(2, Math.ceil(Math.max(...counts) / 2) * 2);
  const y = v => P.t + (H - P.t - P.b) * (1 - v / top);
  let grid = '';
  for (let v = 0; v <= top; v += top > 10 ? 2 : 1) grid += `<line class="tl-grid" x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}"/><text class="tl-ax" x="${P.l - 12}" y="${y(v) + 5}" text-anchor="end">${v}</text>`;
  grid += monthGrid(ax, P.t, H - P.b, H - P.b + 28);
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
<defs><clipPath id="tl-clip"><rect class="tl-clip" x="0" y="0" width="${W}" height="${H}"/></clipPath><clipPath id="tl-plot"><rect x="${P.l - 2}" y="0" width="${W - P.l - P.r + 4}" height="${H}"/></clipPath></defs>
${grid}${spec}<g clip-path="url(#tl-plot)"><g class="tl-ghost" aria-hidden="true"><g class="tl-zx">${lines}</g></g><g clip-path="url(#tl-clip)"><g class="tl-zx">${lines}</g></g></g>${cursor(P.l, W - P.r, P.t - 8, H - P.b)}${dots}</svg>`;
}

// Chart 2: one row per client, one feature badge per release that shipped it. Badges closer than GAP spread out around
// their dates, so several features in one month all stay visible. GAP is the painted width at its largest: radius R,
// a 2 unit stroke and the 1.1 scale phones draw (style.css), so neighbours never overlap
const R = 9, GAP = 22;
function clientsSvg(data, list, ax, W, P) {
  const rows = [...new Set(list.map(r => r.c))]
    .sort((a, b) => list.filter(r => r.c === b).length - list.filter(r => r.c === a).length || TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.name.localeCompare(b.name));
  const RH = 30, H = P.t + rows.length * RH + P.b;
  const grid = monthGrid(ax, P.t - 8, H - P.b, H - P.b + 26);
  const body = rows.map((c, i) => {
    const Y = P.t + i * RH + RH / 2;
    const own = list.filter(r => r.c === c);
    const xs = spread(own.map(r => ax.x(day(r.date))), GAP, P.l + GAP / 2, W - P.r + GAP / 2);
    const dots = own.map((r, j) => {
      const X = xs[j], use = `<use href="#fi-${r.k}" x="${X - 6}" y="${Y - 6}" width="12" height="12"/>`;
      const badge = r.partial
        ? `<g class="tl-badge part" color="${hue(r.f)}"><circle cx="${X}" cy="${Y}" r="${R}"/>${use}</g>`
        : `<g class="tl-badge"><circle cx="${X}" cy="${Y}" r="${R}" fill="${hue(r.f)}"/>${use}</g>`;
      return `<a class="tl-pt" href="/clients/${attr(c.slug)}/" data-f="${r.k}" data-t="${t0(ax, r.date)}" data-x="${X}" data-tip="${attr(say(r))}" data-logo="${attr(c.logo)}"><title>${esc(say(r))}</title>${badge}</a>`;
    }).join('');
    return `<g class="tl-row"><line class="tl-rule" x1="${P.l}" x2="${W - P.r}" y1="${Y}" y2="${Y}"/><a href="/clients/${attr(c.slug)}/"><image href="/assets/logos/${attr(c.logo)}" x="8" y="${Y - 10}" width="20" height="20"/><text class="tl-name" x="36" y="${Y + 5}">${esc(c.name)}</text><text class="tl-tier t-${c.tier}" x="${P.l - 14}" y="${Y + 5}" text-anchor="end">${c.tier}</text></a>${dots}</g>`;
  }).join('');
  return `<svg class="tl-svg" viewBox="0 0 ${W} ${H}" role="group" aria-labelledby="tl-b-t" data-gap="${GAP}"><title id="tl-b-t">Which feature each MCP client shipped, and when</title>${grid}${body}${cursor(P.l, W - P.r, P.t - 8, H - P.b)}</svg>`;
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
  const legend = FEATURES.map(([k, label], i) => `<li><a href="${featureUrl(k)}" data-f="${k}">${icon(k, hue(i))}${esc(label)}<b class="tl-n">${list.filter(r => r.k === k).length}</b></a></li>`).join('');
  const zoom = `<div class="tl-zoom" role="group" aria-label="Period shown">${periods(data, ax).map(([label, from], i) => `<button type="button" data-from="${from}" aria-pressed="${!i}">${label}</button>`).join('')}</div>`;
  return `<section id="adoption" class="wrap sec tl-sec"><div class="sec-hd"><h2>Adoption over time</h2><p class="note">Every point is a client release that shipped a feature, dated by its release note. Press play, drag the slider or, on a wide screen, keep scrolling: each release pops up as the date reaches it. Hover a point for its release, and click or tap it to open the client. Triangles on the axis mark each feature's spec milestone.${undated ? ` ${undated} supported cells have no release date yet, so they are not placed.` : ''}</p></div>
${stage(ax, true, `${bar(data, ax, list.at(-1), 'the adoption charts', zoom)}
<ul class="tl-legend">${legend}</ul>
<div class="tl-a">${feed(data, list, 'Latest releases on the chart')}${adoptionSvg(data, list, ax, W, 520, P)}</div>`)}
<h3 class="tl-h">Client by client</h3>
<div class="tl-b">${clientsSvg(data, list, axB, W, PB)}</div>
<div class="tl-tip" hidden></div></section>`;
}

// One client's road to today: a step chart of how many features it supported, rising at each dated release by 1 for
// full support and 0.5 for partial (the rubric's points), each step marked with the icon of the feature it added. Spec
// milestones sit faintly on the time axis, and today's count, tier and score close the line. Same Play button, slider and
// announcement feed as the home page; without JS the chart shows today
const num = v => String(+v.toFixed(1));
const LABEL = Object.fromEntries(COLUMNS);
// The steps of a step chart: releases grouped by `key` share one riser, each adding 1 (or half for partial support).
// A half step is closer than a badge is wide, so a badge that would cover an earlier one takes the nearest free spot
// along its level, left or right, tied to the riser by a short line. Phones draw badges 1.15 times larger
// (style.css), so the gap is measured at that size
function stepMarks(list, ax, y, x0, x1, R, key, mark) {
  const byKey = new Map();
  for (const r of list) {
    const k = key(r);
    if (!byKey.has(k)) byKey.set(k, { date: r.date, rs: [] });
    byKey.get(k).rs.push(r);
  }
  const groups = [...byKey.values()];
  const placed = [], CLEAR = 2.3 * R + 2;
  let v = 0, d = `M${x0},${y(0)}`;
  const steps = groups.map(g => {
    const X = ax.x(day(g.date));
    const marks = g.rs.map(r => {
      v += r.partial ? 0.5 : 1;
      const Y = y(v);
      // The nearest free spot inside the plot, left before right at each distance
      const slots = [X, ...Array.from({ length: 16 }, (_, i) => [X - (i + 1) * R, X + (i + 1) * R]).flat()].filter(x => x - R >= x0 && x + R <= x1);
      const cx = slots.find(x => !placed.some(([px, py]) => Math.hypot(px - x, py - Y) < CLEAR)) ?? X;
      placed.push([cx, Y]);
      const tie = cx === X ? '' : `<line class="tl-tie" x1="${Math.min(cx + R, X)}" x2="${Math.max(cx - R, X)}" y1="${Y}" y2="${Y}"/>`;
      return mark(r, cx, Y, R, tie);
    });
    d += `H${X}V${y(v)}`;
    return `<g class="tl-step" data-t="${t0(ax, g.date)}">${marks.join('')}</g>`;
  });
  return { steps, groups, d: `${d}H${x1}`, v };
}

export function clientTimeline(data, c, featureUrl) {
  const list = releases({ ...data, clients: [c] }).list;
  if (!list.length) return '';
  // Narrower than the home charts, so the steps and icons stay readable when the chart shrinks to a phone
  const W = 760, H = 440, P = { l: 44, r: 112, t: 24, b: 44 }, top = SCORED.length;
  const ax = axis(data, list, P.l, W - P.r);
  const y = v => +(P.t + (H - P.t - P.b) * (1 - v / top)).toFixed(1);
  const X1 = W - P.r;
  let grid = '';
  for (let v = 0; v <= top; v++) grid += `<line class="tl-grid" x1="${P.l}" x2="${X1}" y1="${y(v)}" y2="${y(v)}"/>${v % 2 ? '' : `<text class="tl-ax" x="${P.l - 12}" y="${y(v) + 5}" text-anchor="end">${v}</text>`}`;
  // Every other month label, so they never touch at this width
  grid += ax.ticks.filter((t, i) => i % 2 === 0).map(t => `<text class="tl-ax" x="${ax.x(t)}" y="${H - P.b + 28}" text-anchor="middle">${tickLabel(t)}</text>`).join('');
  // Each feature's spec milestone, a faint line and a triangle on the time axis
  const spec = data.features.filter(f => f.spec_date && day(String(f.spec_date)) >= ax.start && FEATURES.some(([k]) => k === f.id)).map(f => {
    const i = FEATURES.findIndex(([k]) => k === f.id), X = ax.x(day(String(f.spec_date)));
    return `<g class="tl-spec" data-f="${f.id}" data-t="${t0(ax, String(f.spec_date))}" data-card="${attr(JSON.stringify(specCard(f)))}"><title>${esc(`${f.label}: ${f.spec_event ?? 'entered the MCP spec'}, ${formatDate(String(f.spec_date))}`)}</title><line x1="${X}" x2="${X}" y1="${P.t}" y2="${H - P.b}" stroke="${hue(i)}"/><path d="M${X - 6},${H - P.b + 2}h12l-6,9z" fill="${hue(i)}"/></g>`;
  }).join('');
  const { steps, groups, d, v } = stepMarks(list, ax, y, P.l, X1, 13, r => `${r.date}@${r.version ?? ''}`, (r, cx, Y, R, tie) => {
    const badge = r.partial
      ? `<g class="tl-badge part" color="${hue(r.f)}"><circle cx="${cx}" cy="${Y}" r="${R}"/><use href="#fi-${r.k}" x="${cx - 8}" y="${Y - 8}" width="16" height="16"/>${tie}</g>`
      : `<g class="tl-badge"><circle cx="${cx}" cy="${Y}" r="${R}" fill="${hue(r.f)}"/><use href="#fi-${r.k}" x="${cx - 8}" y="${Y - 8}" width="16" height="16"/>${tie}</g>`;
    return `<a class="tl-pt" href="${featureUrl(r.k)}" data-f="${r.k}" data-t="${t0(ax, r.date)}" data-w="${r.partial ? 0.5 : 1}" data-tip="${attr(say(r))}" data-logo="${attr(c.logo)}" data-card="${attr(JSON.stringify(cardOf(r)))}"><title>${esc(say(r))}</title>${badge}</a>`;
  });
  const dated = v, total = baseScore(c);
  // Supported cells no release dates (Live tool lists never has one) join the line at today, dashed
  const undated = SCORED.filter(k => ['y', 'p'].includes(c.cells[k].value) && !list.some(r => r.k === k)).map(k => LABEL[k]);
  const rise = total > dated ? `<g class="tl-undated"><title>${esc(`${num(total - dated)} more supported today with no dated release: ${undated.join(', ')}`)}</title><path d="M${X1},${y(dated)}V${y(total)}"/><circle cx="${X1}" cy="${y(total)}" r="5"/></g>` : '';
  // Today's count, tier and score, stacked in the right margin from where the line ends. The score takes off the
  // overdue penalty the line leaves out, so it can be lower than the count
  const score = featureScore(c), off = overdueOff(c);
  const why = off ? `${num(off)} off for lacking ${c.overdue.map(k => LABEL[k]).join(', ')}${off > total ? ', floored at 0' : ''}` : 'nothing overdue';
  const endY = Math.min(H - P.b - 84, Math.max(P.t + 24, y(total)));
  const end = `<g class="tl-end"><text class="tl-sum" x="${X1 + 22}" y="${endY + 8}">${num(total)}</text><text class="tl-of" x="${X1 + 22}" y="${endY + 30}" data-top="${top}">of ${top} today</text><text class="tl-of" x="${X1 + 22}" y="${endY + 46}">supported</text><g class="tl-tierbox t-${attr(c.tier)}"><title>${esc(`${c.tier} tier today`)}</title><rect x="${X1 + 22}" y="${endY + 58}" width="36" height="36" rx="10"/><text x="${X1 + 40}" y="${endY + 84}" text-anchor="middle">${esc(c.tier)}</text></g><text class="tl-score" x="${X1 + 22}" y="${endY + 112}"><title>${esc(`Score ${num(score)} of ${top}: ${why}`)}</title>score ${num(score)}</text></g>`;
  const label = `How many of the ${top} scored MCP features ${c.name} supported over time: ${num(total)} today, scoring ${num(score)} (${why}), ${c.tier} tier. ${list.map(say).join('. ')}.`;
  const svg = `<svg class="tl-svg tl-steps" viewBox="0 0 ${W} ${H}" role="group" aria-label="${attr(label)}" data-undated="${num(total - dated)}">
<defs><clipPath id="tl-clip"><rect class="tl-clip" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>${grid}${spec}<g aria-hidden="true"><path class="tl-step-ghost" d="${d}"/></g><g clip-path="url(#tl-clip)" aria-hidden="true"><path class="tl-area" d="${d}V${y(0)}H${P.l}Z"/><path class="tl-step-line" d="${d}"/></g>${rise}${end}${cursor(P.l, X1, P.t - 8, H - P.b)}${steps.join('')}</svg>`;
  const supported = FEATURES.map(([k, l], i) => [k, l, i]).filter(([k]) => ['y', 'p'].includes(c.cells[k].value));
  const legend = supported.length ? `<ul class="tl-legend">${supported.map(([k, l, i]) => `<li><a href="${featureUrl(k)}" data-f="${k}">${icon(k, hue(i))}${esc(l)}${c.cells[k].value === 'p' ? ' <small>partly</small>' : ''}</a></li>`).join('')}</ul>` : '';
  return `<section id="timeline" class="tl-sec tl-client"><h2 class="checks-hd">How ${esc(c.name)} got here</h2><p class="note">${groups.length} dated release${groups.length === 1 ? '' : 's'} shipped ${list.length} feature${list.length === 1 ? '' : 's'}. The line steps up by one for each feature ${esc(c.name)} shipped and by half for partial support, marked with the feature's icon. Triangles on the time axis mark when a feature reached the spec. Press play or drag the slider to replay it.</p>
${stage(ax, false, `${bar(data, ax, list.at(-1), `${c.name}'s timeline`)}
${legend}
${feed(data, list, `${c.name}'s latest releases`)}
<div class="tl-a">${svg}</div>`)}
<div class="tl-tip" hidden></div></section>`;
}

// A feature page's chart: how many clients support the feature over time, one step per client release that shipped
// it, marked with that client's logo, and the feature's dated milestones on the time axis. Same Play button, slider
// and feed as the other charts. Live tool lists has no dated releases (see FEATURES), so it gets no chart
export function featureTimeline(data, k) {
  const i = FEATURES.findIndex(([f]) => f === k);
  if (i < 0) return '';
  const list = releases(data).list.filter(r => r.k === k);
  if (!list.length) return '';
  const f = data.features.find(x => x.id === k), n = data.clients.length;
  const marks = [...(f.spec_date ? [{ date: String(f.spec_date), event: f.spec_event }] : []), ...(f.milestones ?? []).map(m => ({ date: String(m.date), event: m.event }))];
  const weightOf = c => ({ y: 1, p: 0.5 })[c.cells[k].value] ?? 0;
  const total = data.clients.reduce((s, c) => s + weightOf(c), 0);
  const W = 760, H = 440, P = { l: 44, r: 112, t: 24, b: 44 }, top = Math.max(4, Math.ceil(total / 2) * 2);
  const ax = axis(data, list, P.l, W - P.r, marks.map(m => m.date));
  const y = v => +(P.t + (H - P.t - P.b) * (1 - v / top)).toFixed(1);
  const X1 = W - P.r;
  let grid = '';
  for (let v = 0; v <= top; v += top > 12 ? 2 : 1) grid += `<line class="tl-grid" x1="${P.l}" x2="${X1}" y1="${y(v)}" y2="${y(v)}"/><text class="tl-ax" x="${P.l - 12}" y="${y(v) + 5}" text-anchor="end">${v}</text>`;
  grid += ax.ticks.filter((t, j) => j % 2 === 0).map(t => `<text class="tl-ax" x="${ax.x(t)}" y="${H - P.b + 28}" text-anchor="middle">${tickLabel(t)}</text>`).join('');
  const milestone = m => ({ who: 'MCP spec', what: f.label, f: k, hue: hue(i), note: `${m.event} · ${formatDate(m.date)}` });
  const spec = marks.map(m => {
    const X = ax.x(day(m.date));
    return `<g class="tl-spec" data-f="${k}" data-t="${t0(ax, m.date)}" data-card="${attr(JSON.stringify(milestone(m)))}"><title>${esc(`${m.event}, ${formatDate(m.date)}`)}</title><line x1="${X}" x2="${X}" y1="${P.t}" y2="${H - P.b}" stroke="${hue(i)}"/><path d="M${X - 6},${H - P.b + 2}h12l-6,9z" fill="${hue(i)}"/></g>`;
  }).join('');
  const { steps, d, v } = stepMarks(list, ax, y, P.l, X1, 13, r => r.date, (r, cx, Y, R, tie) =>
    `<a class="tl-pt" href="/clients/${attr(r.c.slug)}/" data-f="${k}" data-t="${t0(ax, r.date)}" data-w="${r.partial ? 0.5 : 1}" data-tip="${attr(say(r))}" data-logo="${attr(r.c.logo)}" data-card="${attr(JSON.stringify(cardOf(r)))}"><title>${esc(say(r))}</title><g class="tl-badge logo${r.partial ? ' part' : ''}" color="${hue(i)}"><circle cx="${cx}" cy="${Y}" r="${R}"/><image href="/assets/logos/${attr(r.c.logo)}" x="${cx - 9}" y="${Y - 9}" width="18" height="18"/>${tie}</g></a>`);
  // Clients that support it with no dated release join the line at today, dashed
  const undated = data.clients.filter(c => weightOf(c) && !list.some(r => r.c === c));
  const rise = total > v ? `<g class="tl-undated"><title>${esc(`${num(total - v)} more today with no dated release: ${undated.map(c => c.name).join(', ')}`)}</title><path d="M${X1},${y(v)}V${y(total)}"/><circle cx="${X1}" cy="${y(total)}" r="5"/></g>` : '';
  const endY = Math.min(H - P.b - 50, Math.max(P.t + 24, y(total)));
  const full = data.clients.filter(c => weightOf(c) === 1).length, part = data.clients.filter(c => weightOf(c) === 0.5).length;
  const end = `<g class="tl-end"><title>${esc(`Today ${full} full and ${part} partial of ${n} clients: partial support counts half`)}</title><text class="tl-sum" x="${X1 + 22}" y="${endY + 8}">${num(total)}</text><text class="tl-of" x="${X1 + 22}" y="${endY + 30}" data-top="${n}">of ${n} today</text><text class="tl-of" x="${X1 + 22}" y="${endY + 46}">support it</text></g>`;
  const label = `How many of the ${n} MCP clients supported ${f.label} over time, partial support counting half: ${num(total)} today. ${list.map(say).join('. ')}.`;
  const svg = `<svg class="tl-svg tl-steps" viewBox="0 0 ${W} ${H}" role="group" aria-label="${attr(label)}" data-undated="${num(total - v)}">
<defs><clipPath id="tl-clip"><rect class="tl-clip" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>${grid}${spec}<g aria-hidden="true"><path class="tl-step-ghost" d="${d}"/></g><g clip-path="url(#tl-clip)" aria-hidden="true"><path class="tl-area" d="${d}V${y(0)}H${P.l}Z"/><path class="tl-step-line" d="${d}"/></g>${rise}${end}${cursor(P.l, X1, P.t - 8, H - P.b)}${steps.join('')}</svg>`;
  const news = [...marks.map(m => ({ date: m.date, c: milestone(m) })), ...list.map(r => ({ date: r.date, c: cardOf(r) }))].sort((a, b) => a.date.localeCompare(b.date));
  const feedHtml = `<ol class="tl-news" aria-label="${attr(`Latest ${f.label} releases`)}">${news.slice(-4).reverse().map(e => card(e.c)).join('')}</ol>`;
  return `<section id="adoption" class="tl-sec tl-client tl-feature"><h2>Adoption over time</h2><p class="note">The line steps up by one for each client release that shipped ${esc(f.label)}, by half for partial support, marked with the client's logo. Triangles on the time axis mark its spec milestones.${undated.length ? ` ${undated.length} supporting client${undated.length === 1 ? ' has' : 's have'} no dated release yet, so ${undated.length === 1 ? 'it joins' : 'they join'} the line at today.` : ''} Press play or drag the slider to replay it.</p>
${stage(ax, false, `${bar(data, ax, list.at(-1), `the ${f.label} timeline`)}
${feedHtml}
<div class="tl-a">${svg}</div>`)}
<div class="tl-tip" hidden></div></section>`;
}
