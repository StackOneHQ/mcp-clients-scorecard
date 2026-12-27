// Website behaviour: command palette, live filters with shareable URLs, compare, matrix sorting and
// evidence popovers. Plain JS, no dependencies. Every page works without it: this only adds to the
// server-rendered HTML. No inline styles or scripts (see the CSP in _headers); CSSOM writes are fine.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  document.documentElement.classList.add('js');
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  $$('[data-mod]').forEach(k => { k.textContent = mac ? '⌘' : 'Ctrl'; });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MARK = { y: 'Yes', p: 'Partial', n: 'No', na: 'n/a' };
  const ORDER = { y: 3, p: 2, n: 1, na: 0 };
  const TIER = { S: 5, A: 4, B: 3, C: 2, D: 1 };
  const GLYPH = {
    check: '<path d="M20 6 9 17l-5-5"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-3-3 6.3-6.3a4 4 0 0 1-5-5L13 5z"/>',
    columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
    download: '<path d="M12 4v12m-5-5 5 5 5-5M5 20h14"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
    pr: '<circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/><path d="M6 8v8M18 16V9a3 3 0 0 0-3-3h-4m2-2-2 2 2 2"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  };
  const featIcon = id => (id && document.getElementById(`fi-${id}`) ? `<svg class="ico fi" aria-hidden="true" focusable="false"><use href="#fi-${esc(id)}"/></svg>` : '');
  let data;
  const getData = () => (data ||= fetch('/data.json').then(r => r.json()));
  const path = u => new URL(u, location.href).pathname;

  // ---------- toast and copy
  const toast = Object.assign(document.createElement('div'), { className: 'toast', role: 'status' });
  document.body.append(toast);
  let toastTimer;
  const say = msg => { toast.textContent = msg; toast.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('on'), 1600); };
  const copy = text => navigator.clipboard.writeText(text).then(() => say('Copied'), () => say('Copy failed: select and copy by hand'));
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-copy]');
    if (b) copy(b.dataset.copy);
    const x = e.target.closest('[data-close]');
    if (x) x.closest('dialog')?.close();
  });

  // ---------- popovers made of a details element (the client page's Embed): they open without JS; this closes them on
  // Escape or a press outside
  const pops = $$('details[data-pop]');
  document.addEventListener('pointerdown', e => pops.forEach(d => { if (d.open && !d.contains(e.target)) d.open = false; }));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') for (const d of pops) if (d.open) { d.open = false; $('summary', d).focus(); } });

  // ---------- client page: "See the proof" opens a side panel; without JS the details expand in place
  const drawer = $('#proof');
  // A #compare= hash names the reader's comparison: it comes back when the panel closes
  let hashBefore = '';
  const openProof = d => {
    const card = d.closest('.check');
    $('#proof-title', drawer).innerHTML = `${esc($('h3', card).textContent)} <span class="ck-v">${$('.ck-v', card).innerHTML}</span>`;
    $('.drawer-body', drawer).innerHTML = $('.proof-body', d).innerHTML;
    if (!drawer.open) hashBefore = location.hash.startsWith('#compare=') ? location.hash : '';
    history.replaceState(null, '', '#' + d.id);
    drawer.showModal();
  };
  if (drawer) {
    $$('details.proof > summary').forEach(sm => sm.addEventListener('click', e => { e.preventDefault(); openProof(sm.parentElement); }));
    drawer.addEventListener('close', () => { history.replaceState(null, '', location.pathname + location.search + hashBefore); hashBefore = ''; });
    const onBackdrop = e => {
      const r = drawer.getBoundingClientRect();
      return e.target === drawer && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    };
    let pressedBackdrop = false;
    drawer.addEventListener('pointerdown', e => { pressedBackdrop = onBackdrop(e); });
    drawer.addEventListener('click', e => { if (pressedBackdrop && onBackdrop(e)) drawer.close(); });
    const hashed = location.hash.startsWith('#proof-') && document.getElementById(location.hash.slice(1));
    if (hashed && hashed.matches('details.proof')) openProof(hashed);
  }

  // ---------- hero: "who supports X?". The feature links become tabs that regroup the client links
  const ask = $('.ask');
  if (ask) {
    const tabs = $$('[data-ask]', ask), main = $('.ask-main', ask);
    const links = $$('[data-c]', ask).sort((a, b) => a.dataset.r - b.dataset.r);
    // Every client's values are already on its card in the tier list
    const support = new Map($$('.card').map(c => [c.dataset.client, c.dataset]));
    const valueOf = (a, k) => ['y', 'p', 'na'].find(v => support.get(a.dataset.c)[v].split(' ').includes(k)) || 'n';
    const label = t => $('span', t).textContent;
    const stagger = () => $$('.ask-who li', ask).forEach((li, i) => { li.style.animationDelay = `${i * 9}ms`; });
    const pickAsk = t => {
      const k = t.dataset.ask, by = { y: [], p: [], n: [], na: [] };
      for (const a of links) { a.className = valueOf(a, k); by[a.className].push(a.parentElement); }
      const y = by.y.length, p = by.p.length;
      const who = $('.ask-who', ask);
      who.replaceChildren(...by.y, ...by.p);
      who.scrollTop = 0;
      for (const ul of $$('.ask-not ul', ask)) {
        const rest = by[ul.dataset.v];
        ul.replaceChildren(...rest);
        ul.parentElement.hidden = !rest.length;
      }
      $('.ask-n b', ask).textContent = y;
      $('.ask-n strong', ask).textContent = label(t);
      $('.ask-p', ask).textContent = p ? `, ${p} partly` : '';
      $$('.ask-meter i', ask).forEach((m, i) => { m.className = i < y ? 'y' : i < y + p ? 'p' : ''; });
      $('.ask-more a', ask).href = t.href;
      $('.ask-more button', ask).dataset.apply = k;
      main.classList.toggle('few', y + p <= Number(main.dataset.few));
      main.setAttribute('aria-labelledby', t.id);
      tabs.forEach(b => { b.classList.toggle('on', b === t); b.setAttribute('aria-selected', b === t); b.tabIndex = b === t ? 0 : -1; });
      stagger();
    };
    Object.assign(main, { id: 'ask-main', role: 'tabpanel' });
    $('.ask-rail', ask).setAttribute('role', 'tablist');
    tabs.forEach((t, i) => {
      Object.assign(t, { id: `ask-${t.dataset.ask}`, role: 'tab' });
      t.setAttribute('aria-controls', main.id);
      t.addEventListener('click', e => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        pickAsk(t);
      });
      t.addEventListener('keydown', e => {
        if (e.key === ' ') { e.preventDefault(); pickAsk(t); return; }
        const n = tabs.length;
        const j = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1 + n, ArrowUp: i - 1 + n, Home: 0, End: n - 1 }[e.key];
        if (j === undefined) return;
        e.preventDefault();
        const next = tabs[j % n];
        pickAsk(next);
        next.focus();
      });
    });
    pickAsk(tabs[0]);

    // All of one client's checks at a glance. Hidden from assistive tech: the link opens the page that lists them
    const peek = Object.assign(document.createElement('div'), { className: 'peek' });
    peek.setAttribute('aria-hidden', 'true');
    document.body.append(peek);
    const hidePeek = () => peek.classList.remove('on');
    const showPeek = a => {
      const tier = $('.tb', a).textContent;
      peek.innerHTML = `<p>${esc($('.nm', a).textContent)}<span class="tb t-${esc(tier)}">${esc(tier)}</span></p><ul>${tabs.map(t => { const v = valueOf(a, t.dataset.ask); return `<li class="${v}"><i class="bdot ${v}"></i>${esc(label(t))}</li>`; }).join('')}</ul>`;
      const r = a.getBoundingClientRect(), w = peek.offsetWidth, h = peek.offsetHeight;
      peek.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
      peek.style.top = `${r.bottom + 8 + h < innerHeight ? r.bottom + 8 : r.top - h - 8}px`;
      peek.classList.add('on');
    };
    const peekAt = e => { const a = e.target.closest('[data-c]'); if (a) showPeek(a); else hidePeek(); };
    ask.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') peekAt(e); });
    ask.addEventListener('pointerleave', hidePeek);
    ask.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) peekAt(e); });
    ask.addEventListener('focusout', hidePeek);
    addEventListener('scroll', hidePeek, { passive: true, capture: true });
  }

  // ---------- recent changes: one kind at a time. The CSS hides rows by the section's data-f
  const changes = $('#changes');
  if (changes) {
    const clTabs = $$('[data-cl]', changes);
    const empty = $('.cl-empty', changes);
    const recent = $$('#cl-recent li', changes);
    const more = $('.cl-more', changes);
    const older = more ? $$('li', more) : [];
    const load = $('.cl-load', changes);
    const PAGE = Number(changes.dataset.page);
    let f = 'all', limit = PAGE;
    const shown = li => f === 'all' || li.dataset.kind === f;
    // .over hides the current tab's rows past the limit; rows of other kinds are hidden by data-f
    const paginate = () => {
      let i = 0;
      for (const li of recent) li.classList.toggle('over', shown(li) && i++ >= limit);
      const left = i - limit;
      if (!load) return;
      load.hidden = left <= 0;
      $('.cl-load-t', load).textContent = `Show ${Math.min(left, PAGE)} more`;
      $('.n', load).textContent = `of ${left}`;
    };
    load?.addEventListener('click', ev => {
      ev.preventDefault();
      const next = recent.filter(shown)[limit];
      limit += PAGE;
      paginate();
      // The button hides on the last page: keep keyboard focus in the list instead of losing it to <body>
      if (load.hidden && next) { next.tabIndex = -1; next.focus(); }
    });
    paginate();
    clTabs.forEach(b => b.addEventListener('click', () => {
      f = b.dataset.cl;
      limit = PAGE;
      clTabs.forEach(t => t.setAttribute('aria-pressed', t === b));
      changes.dataset.f = f;
      empty.hidden = recent.some(shown);
      paginate();
      if (more) {
        const n = older.filter(shown).length;
        $('.cl-n', more).textContent = n;
        more.hidden = !n;
      }
    }));
  }

  // ---------- evidence popover (matrix and compare cells)
  // Hidden from assistive tech until it shows: an empty tooltip has no accessible name
  const TRIGGER = '[data-ev],[data-evh]';
  const pop = Object.assign(document.createElement('div'), { className: 'pop', id: 'pop', role: 'tooltip' });
  pop.setAttribute('aria-hidden', 'true');
  pop.inert = true;
  document.body.append(pop);
  let popFor = null;
  // Mouse shows the popover on hover; touch and pen show it on the first tap, with a link to the source
  let touch = matchMedia('(hover: none)').matches;
  document.addEventListener('pointerdown', e => { touch = e.pointerType !== 'mouse'; }, { passive: true, capture: true });
  let hideTimer;
  function showPop(el) {
    clearTimeout(hideTimer);
    popFor?.removeAttribute('aria-describedby');
    popFor = el;
    el.setAttribute('aria-describedby', 'pop');
    // Right after its trigger in the DOM, so Tab moves from the cell into the evidence links
    if (el.nextElementSibling !== pop) el.after(pop);
    const v = el.dataset.v;
    const head = el.dataset.head || '';
    pop.innerHTML = `<div class="ph">${v && MARK[v] ? `<img src="/assets/icons/${v}.svg" alt="">${MARK[v]}` : esc(el.textContent.trim())}${head ? ` <span class="muted">· ${esc(head)}</span>` : ''}</div>`
      + '<div class="pb"></div>'
      + `<div class="pm">${esc(el.dataset.m)}${el.dataset.ck ? ` · checked ${esc(el.dataset.ck)}` : ''}</div>`;
    // data-evh is the evidence Markdown rendered and escaped by the build (render/evidence.mjs); plain text otherwise
    const body = $('.pb', pop);
    if (el.dataset.evh) body.innerHTML = el.dataset.evh; else body.textContent = el.dataset.ev;
    // Touch has no hover to reach the source, so it gets a link: built as a node, and only to an https page
    const src = touch ? el.href || el.dataset.src : '';
    if (src?.startsWith('https://')) {
      const row = Object.assign(document.createElement('div'), { className: 'pm' });
      row.append(Object.assign(document.createElement('a'), { href: src, rel: 'nofollow', textContent: 'Open source ↗' }));
      pop.append(row);
    }
    pop.classList.toggle('touch', touch);
    // Only a popover with links takes the pointer; one without lets it pass to the cells beneath
    const live = !!$('a', pop);
    pop.classList.toggle('live', live);
    pop.setAttribute('role', live ? 'dialog' : 'tooltip');
    if (live) pop.setAttribute('aria-label', 'Evidence'); else pop.removeAttribute('aria-label');
    const r = el.getBoundingClientRect();
    // Measured from the left edge: left at its last spot near the right, it would shrink to fit and come out narrow
    pop.style.left = '0px';
    pop.classList.add('on');
    pop.setAttribute('aria-hidden', 'false');
    pop.inert = false;
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
    let y = r.bottom + 8;
    if (y + h > innerHeight - 8) y = r.top - h - 8;
    pop.style.left = `${x}px`;
    pop.style.top = `${Math.max(8, y)}px`;
  }
  const hidePop = () => { clearTimeout(hideTimer); popFor?.removeAttribute('aria-describedby'); pop.classList.remove('on'); pop.setAttribute('aria-hidden', 'true'); pop.inert = true; popFor = null; };
  // The evidence can hold links, so the pointer may cross the gap into the card: it hides only once the pointer is in neither
  // Pointer and scroll never hide a popover that holds the keyboard focus: focusout does that
  const hideUnlessFocused = () => { if (!pop.contains(document.activeElement)) hidePop(); };
  const hideSoon = () => { clearTimeout(hideTimer); hideTimer = setTimeout(hideUnlessFocused, 200); };
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    touch = false;
    if (pop.contains(e.target)) return clearTimeout(hideTimer);
    const el = e.target.closest(TRIGGER);
    if (el) {
      clearTimeout(hideTimer);
      if (el === popFor) return;
      // Hovering another cell wins, and keyboard focus on the old popover's link goes back to its cell, not the page
      if (pop.contains(document.activeElement)) popFor?.focus({ preventScroll: true });
      showPop(el);
    }
  });
  document.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse' || !popFor) return;
    const from = pop.contains(e.target) ? pop : e.target.closest(TRIGGER);
    if (from && !from.contains(e.relatedTarget)) hideSoon();
  });
  // A tap focuses the cell before its click; leave touch to the click handler so the first tap shows the evidence
  document.addEventListener('focusin', e => { const el = !pop.contains(e.target) && e.target.closest(TRIGGER); if (el && !touch) showPop(el); });
  document.addEventListener('focusout', e => {
    const from = pop.contains(e.target) ? pop : e.target.closest(TRIGGER);
    if (from && !pop.contains(e.relatedTarget) && !popFor?.contains(e.relatedTarget)) hidePop();
  });
  document.addEventListener('click', e => {
    if (!touch) return;
    const el = e.target.closest(TRIGGER);
    if (el && popFor !== el) { e.preventDefault(); showPop(el); } else if (!e.target.closest('.pop')) hidePop();
  });
  addEventListener('scroll', () => { if (!touch) hideUnlessFocused(); }, { passive: true, capture: true });

  // ---------- filters on the home page, mirrored in the URL (?q=&g=&f=)
  const board = $('#board');
  let setFeature = null;
  if (board) {
    const q = $('#q'), count = $('#count'), reset = $('#reset');
    const featBtns = $$('[data-feat]'), groupBtns = $$('[data-g]');
    const cards = $$('.card'), rows = $$('.matrix tbody tr[data-client]'), lanes = $$('.lane');
    const total = cards.length;
    const params = new URLSearchParams(location.search);
    const known = (attr, v) => featBtns.concat(groupBtns).some(b => b.dataset[attr] === v);
    const state = { q: params.get('q') || '', g: known('g', params.get('g')) ? params.get('g') : 'all', f: new Set((params.get('f') || '').split(',').filter(f => known('feat', f))) };
    const norm = s => s.toLowerCase().replace(/\b([sabcd])[\s-]*tier\b/g, '$1-tier').trim();
    const matches = el => {
      const has = new Set(`${el.dataset.y} ${el.dataset.p}`.split(' ').filter(Boolean));
      if (state.g !== 'all' && el.dataset.group !== state.g) return false;
      for (const f of state.f) if (!has.has(f)) return false;
      const words = norm(state.q).split(/\s+/).filter(Boolean);
      return words.every(w => el.dataset.hay.includes(w));
    };
    const applyFilters = (push = true) => {
      let n = 0;
      for (const c of cards) { const ok = matches(c); c.classList.toggle('out', !ok); if (ok) n++; }
      for (const r of rows) r.hidden = !matches(r);
      for (const tb of $$('.matrix tbody')) $('.grp', tb).hidden = !$('tr[data-client]:not([hidden])', tb);
      for (const l of lanes) l.classList.toggle('none', !l.querySelector('.card:not(.out)') && l.querySelector('.card'));
      const active = state.q || state.g !== 'all' || state.f.size;
      board.classList.toggle('filtering', !!active);
      count.innerHTML = `<b>${n}</b> of ${total} clients`;
      reset.classList.toggle('on', !!active);
      q.value = state.q;
      featBtns.forEach(b => b.setAttribute('aria-pressed', state.f.has(b.dataset.feat)));
      groupBtns.forEach(b => b.setAttribute('aria-pressed', b.dataset.g === state.g));
      $$('.matrix [data-k]').forEach(c => c.classList.toggle('hl', state.f.has(c.dataset.k)));
      if (push) {
        const p = new URLSearchParams();
        if (state.q) p.set('q', state.q);
        if (state.g !== 'all') p.set('g', state.g);
        if (state.f.size) p.set('f', [...state.f].join(','));
        const s = p.toString();
        history.replaceState(null, '', `${location.pathname}${s ? `?${s}` : ''}${location.hash}`);
      }
    };
    q.addEventListener('input', () => { state.q = q.value; applyFilters(); });
    featBtns.forEach(b => b.addEventListener('click', () => { const f = b.dataset.feat; state.f.has(f) ? state.f.delete(f) : state.f.add(f); applyFilters(); }));
    groupBtns.forEach(b => b.addEventListener('click', () => { state.g = b.dataset.g; applyFilters(); }));
    reset.addEventListener('click', () => { state.q = ''; state.g = 'all'; state.f.clear(); applyFilters(); q.focus(); });
    setFeature = f => { state.f = new Set([f]); applyFilters(); };
    $$('[data-apply]').forEach(b => b.addEventListener('click', () => { setFeature(b.dataset.apply); board.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); }));
    applyFilters(false);
  }

  // ---------- matrix sorting
  $$('.matrix .sort').forEach(btn => btn.addEventListener('click', () => {
    const table = btn.closest('table');
    const key = btn.dataset.sort;
    const dir = btn.dataset.dir === 'desc' ? 'asc' : btn.dataset.dir === 'asc' ? '' : 'desc';
    $$('.sort', table).forEach(b => { b.dataset.dir = ''; b.removeAttribute('aria-sort'); });
    btn.dataset.dir = dir;
    btn.closest('th').setAttribute('aria-sort', dir ? (dir === 'desc' ? 'descending' : 'ascending') : 'none');
    for (const tb of $$('tbody', table)) {
      const rs = $$('tr[data-client]', tb);
      const val = r => {
        if (key === 'name') return r.dataset.name;
        if (key === 'tier') return TIER[r.dataset.tier] * 100 + +r.dataset.score;
        if (key === 'fix') return +r.dataset.fix;
        const cell = r.querySelector(`[data-k="${key}"] a`);
        if (key === 'protocol') return cell ? cell.textContent.replace(/\D/g, '') || '0' : '0';
        return cell ? ORDER[cell.dataset.v] ?? 0 : 0;
      };
      const byOrder = (a, b) => +a.dataset.i - +b.dataset.i;
      rs.sort(!dir ? byOrder : (a, b) => {
        const x = val(a), y = val(b);
        const c = typeof x === 'string' ? x.localeCompare(y) : x - y;
        return (dir === 'asc' ? c : -c) || byOrder(a, b);
      });
      rs.forEach(r => tb.append(r));
    }
  }));

  // ---------- compare: 2 to 4 clients side by side, state in #compare=a,b. The home page opens it in a dialog from the
  // tray; a client page renders it as a section with the closest clients (render/site.mjs), which works without JS
  const MAX = 4;
  const METHOD = { probe: 'live probe', source: 'source code', docs: 'docs', changelog: 'changelog', issue: 'issue' };
  const SPEC = { g: 3, a: 2, rd: 1, x: 0 };
  // Capped before parsing: a link is untrusted, and every token costs a DOM lookup
  const fromHash = () => (location.hash.slice(0, 2000).match(/compare=([\w,-]+)/) || [])[1]?.split(',', 20).filter(Boolean) || [];
  const grade = (d, v) => { const i = d.spec_versions.indexOf(String(v)); return i === 0 ? 'g' : i === 1 ? 'a' : i > 1 ? 'rd' : 'x'; };
  const names = cs => (cs.length < 2 ? cs.map(c => c.name).join('') : `${cs.slice(0, -1).map(c => c.name).join(', ')} and ${cs.at(-1).name}`);
  // Evidence the server rendered from Markdown: on a client page in its compare cells, on the home page in the matrix
  const evh = Object.fromEntries($$('[data-cell]').map(el => [el.dataset.cell, el.dataset.evh]));
  const evidenceOf = (slug, k) => evh[`${slug}:${k}`] ?? $(`.matrix tr[data-client="${CSS.escape(slug)}"] td[data-k="${CSS.escape(k)}"] > a`)?.dataset.evh ?? '';
  // Any other client's comes from its clients/<slug>/evidence.json; on failure its cells show the plain text
  const loadEvidence = slug => (evidenceOf(slug, 'protocol') ? null : (evh[slug] ??= fetch(`/clients/${encodeURIComponent(slug)}/evidence.json`).then(r => r.json())
    .then(o => { for (const [k, h] of Object.entries(o)) evh[`${slug}:${k}`] = h; }, () => {})));
  // The same markup as cmpTable in render/site.mjs
  function cmpHtml(d, cs, pinned) {
    let diffs = 0;
    const rank = (k, v) => (k === 'protocol' ? SPEC[grade(d, v.value)] : ORDER[v.value] ?? 0);
    const rows = d.features.map(f => {
      const k = f.id, vals = cs.map(c => c.cells[k]);
      const same = vals.every(v => v.value === vals[0].value);
      if (!same) diffs++;
      const top = Math.max(...vals.map(v => rank(k, v)));
      const label = `${featIcon(k)}${esc(f.label)}`;
      return `<tr class="${same ? 'same' : 'diff'}"><th scope="row">${k === 'protocol' ? `<span class="rh">${label}</span>` : `<a class="rh" href="/features/${esc(k)}/">${label}</a>`}</th>${vals.map((v, i) => {
        const inner = k === 'protocol' ? `<span class="pv ${grade(d, v.value)}">${esc(v.value)}</span>` : `<img src="/assets/icons/${esc(v.value)}.svg" alt="" width="18" height="18"><span class="w">${MARK[v.value] ?? ''}</span>${v.value === 'y' && v.label ? `<span class="lbl">${esc(v.label)}</span>` : ''}`;
        return `<td${!same && rank(k, v) === top ? ' class="best"' : ''}><span class="cv" tabindex="0" data-src="${esc(v.source)}" data-ev="${esc(v.evidence_text)}" data-evh="${esc(evidenceOf(cs[i].slug, k))}" data-v="${k === 'protocol' ? '' : esc(v.value)}" data-m="${esc(METHOD[v.method] ?? v.method)}" data-ck="${esc(new Date(`${v.checked}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }))}" data-head="${esc(`${cs[i].name}, ${f.label}`)}">${inner}</span></td>`;
      }).join('')}</tr>`;
    }).join('');
    const fixSame = cs.every(c => c.mcp_bugs_fixed_text === cs[0].mcp_bugs_fixed_text);
    const head = `<tr><th scope="col"><span class="sr">Check</span></th>${cs.map(c => `<th scope="col"><div class="who"><a href="/clients/${esc(c.slug)}/"><span class="lg"><img src="${esc(path(c.logo))}" alt="" width="32" height="32"></span><span class="nm">${esc(c.name)}</span></a><span class="tb t-${esc(c.tier)}" title="${esc(c.tier)} tier">${esc(c.tier)}</span>${c.slug === pinned ? '' : `<button type="button" class="xbtn" data-cmp-rm="${esc(c.slug)}" aria-label="Remove ${esc(c.name)}">×</button>`}</div></th>`).join('')}</tr>`;
    const sum = cs.length < 2 ? 'Add a client to compare.' : diffs ? `${esc(names(cs))} differ on <b>${diffs}</b> of ${d.features.length} checks.` : `${esc(names(cs))} agree on every check.`;
    return [sum, cs.length ? `<table class="cmp-table n-${cs.length}"><thead>${head}</thead><tbody>${rows}<tr class="${fixSame ? 'same' : 'diff'}"><th scope="row"><span class="rh">MCP bugs fixed</span></th>${cs.map(c => `<td class="fix">${esc(c.mcp_bugs_fixed_text)}</td>`).join('')}</tr></tbody></table>` : ''];
  }

  // One comparison: its table, the picker that adds a client, the diff toggle and the share link. sel is the live list
  function comparer(root, { sel, pinned = null, suggested = [], link, onChange }) {
    const out = $('.cmp-out', root);
    const btn = $('.picker-btn', root), pp = $('.picker-pop', root), input = $('input', pp), list = $('.picker-list', pp);
    let opts = [], act = 0;
    const render = async () => {
      const d = await getData();
      const cs = sel.map(s => d.clients.find(c => c.slug === s)).filter(Boolean);
      await Promise.all(cs.map(c => loadEvidence(c.slug)));
      const [sum, table] = cmpHtml(d, cs, pinned);
      $('.cmp-sum', out).innerHTML = sum;
      $('.cmp-wrap', out).innerHTML = table;
      $('[data-cmp-link]', root).dataset.copy = link();
      btn.disabled = sel.length >= MAX;
      btn.title = btn.disabled ? `Compare up to ${MAX} at a time` : '';
    };
    const setAct = i => {
      if (!opts.length) return input.removeAttribute('aria-activedescendant');
      act = (i + opts.length) % opts.length;
      $$('[role=option]', list).forEach(li => li.setAttribute('aria-selected', +li.dataset.i === act));
      $(`[data-i="${act}"]`, list)?.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', `${list.id}-${act}`);
    };
    const draw = async () => {
      const d = await getData();
      const q = input.value.trim().toLowerCase().replace(/\b([sabcd])[\s-]*tier\b/g, '$1-tier');
      const free = c => !sel.includes(c.slug);
      const near = q ? [] : suggested.map(s => d.clients.find(c => c.slug === s)).filter(c => c && free(c)).slice(0, 4);
      const rest = [...d.clients].sort((a, b) => TIER[b.tier] - TIER[a.tier] || a.name.localeCompare(b.name))
        .filter(c => free(c) && !near.includes(c) && `${c.name} ${c.slug} ${c.tier}-tier ${c.group === 'cli' ? 'cli' : 'app ide'}`.toLowerCase().includes(q));
      opts = [...near, ...rest];
      const item = (c, i) => `<li class="pal-item" role="option" id="${list.id}-${i}" data-i="${i}" aria-selected="false"><span class="lg"><img src="${esc(path(c.logo))}" alt=""></span><span class="tt"><b>${esc(c.name)}</b><small>${c.group === 'cli' ? 'CLI' : 'App or IDE'}</small></span><span class="tb t-${esc(c.tier)}" title="${esc(c.tier)} tier">${esc(c.tier)}</span></li>`;
      list.innerHTML = !opts.length ? `<li class="pal-empty">No client matches "${esc(input.value)}"</li>`
        : (near.length ? `<li class="pal-sec" role="presentation">Closest${pinned ? ` to ${esc(d.clients.find(c => c.slug === pinned)?.name ?? '')}` : ''}</li>${near.map(item).join('')}<li class="pal-sec" role="presentation">All clients</li>` : '')
          + rest.map((c, i) => item(c, i + near.length)).join('');
      setAct(0);
    };
    const close = (focus = true) => { if (pp.hidden) return; pp.hidden = true; btn.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); if (focus) btn.focus(); };
    const open = () => { if (btn.disabled) return say(`Compare up to ${MAX} at a time`); pp.hidden = false; btn.setAttribute('aria-expanded', 'true'); input.value = ''; input.focus({ preventScroll: true }); draw(); };
    const pick = c => { if (!c) return; close(); add(c.slug); };
    const add = slug => { if (sel.includes(slug)) return; if (sel.length >= MAX) return say(`Compare up to ${MAX} at a time`); sel.push(slug); changed(); };
    // The table is redrawn, so focus moves to the remove button now in the same place, else to the picker
    const remove = async slug => {
      const i = sel.indexOf(slug);
      if (i < 0 || slug === pinned) return;
      const at = sel.filter(s => s !== pinned).indexOf(slug);
      sel.splice(i, 1);
      await changed();
      const rms = $$('[data-cmp-rm]', out);
      (rms[Math.min(at, rms.length - 1)] ?? btn).focus();
    };
    const changed = () => { onChange?.(); return render(); };
    btn.addEventListener('click', () => (pp.hidden ? open() : close()));
    input.addEventListener('input', draw);
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAct(act + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setAct(act - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(opts[act]); }
      // Escape closes the picker, not the dialog around it
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'Tab') close(false);
    });
    list.addEventListener('pointermove', e => { const li = e.target.closest('[role=option]'); if (li && +li.dataset.i !== act) setAct(+li.dataset.i); });
    list.addEventListener('click', e => { const li = e.target.closest('[role=option]'); if (li) pick(opts[+li.dataset.i]); });
    document.addEventListener('pointerdown', e => { if (!e.target.closest('.picker') || !root.contains(e.target)) close(false); });
    root.addEventListener('click', e => { const rm = e.target.closest('[data-cmp-rm]'); if (rm) remove(rm.dataset.cmpRm); });
    $('[data-cmp-diff]', root).addEventListener('change', e => root.classList.toggle('only-diff', e.target.checked));
    return { render, open, add, close };
  }

  // Home page: + on the board cards fills the tray, which opens the dialog
  const cmpDlg = $('dialog#compare');
  const sel = [];
  const tray = $('#tray');
  function syncCompare() {
    $$('[data-cmp]').forEach(b => {
      const on = sel.includes(b.dataset.cmp);
      b.setAttribute('aria-pressed', on);
      b.textContent = on ? '✓' : '+';
    });
    if (!tray) return;
    tray.classList.toggle('on', sel.length > 0);
    $('.lgs', tray).innerHTML = sel.map(s => { const c = $(`.card[data-client="${s}"] img`); return `<span class="lg">${c ? `<img src="${c.getAttribute('src')}" alt="">` : ''}</span>`; }).join('');
    $('.txt', tray).textContent = sel.length < 2 ? 'Pick one more to compare' : `${sel.length} selected`;
    $('#tray-go').disabled = sel.length < 2;
  }
  const homeCmp = cmpDlg && comparer(cmpDlg, {
    sel,
    link: () => `${location.origin}/#compare=${sel.join(',')}`,
    onChange: () => {
      syncCompare();
      if (cmpDlg.open) history.replaceState(null, '', `${location.pathname}${location.search}${sel.length ? `#compare=${sel.join(',')}` : ''}`);
    },
  });
  function toggleCmp(slug) {
    const i = sel.indexOf(slug);
    if (i >= 0) sel.splice(i, 1);
    else if (sel.length >= MAX) return say(`Compare up to ${MAX} at a time`);
    else sel.push(slug);
    syncCompare();
    if (cmpDlg?.open) homeCmp.render();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cmp]');
    if (b) { e.preventDefault(); toggleCmp(b.dataset.cmp); }
  });
  async function openCompare() {
    if (!cmpDlg) return;
    await homeCmp.render();
    if (sel.length) history.replaceState(null, '', `${location.pathname}${location.search}#compare=${sel.join(',')}`);
    if (!cmpDlg.open) cmpDlg.showModal();
    // One client in: the next step is picking another, so the picker opens
    if (sel.length < 2) homeCmp.open();
  }
  if (cmpDlg) {
    $('#tray-go').addEventListener('click', openCompare);
    $('#tray-clear').addEventListener('click', () => { sel.length = 0; syncCompare(); });
    cmpDlg.addEventListener('close', () => { homeCmp.close(false); if (/compare=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); });
    cmpDlg.addEventListener('click', e => { if (e.target === cmpDlg) cmpDlg.close(); });
    const initial = [...new Set(fromHash())].filter(s => $(`.card[data-client="${CSS.escape(s)}"]`));
    if (initial.length) { sel.push(...initial.slice(0, MAX)); syncCompare(); openCompare(); }
  }
  syncCompare();

  // Client page: the section starts with this client and its closest peers; #compare=a,b restores a shared pick
  const cmpSec = $('section#compare');
  let pageCmp = null;
  // Focus during a smooth scroll stops it in Chrome, so the picker opens once the scroll ends
  const goCompare = () => {
    let done = false;
    const go = () => { if (!done) { done = true; pageCmp.open(); } };
    addEventListener('scrollend', go, { once: true });
    setTimeout(go, 900);
    cmpSec.scrollIntoView({ behavior: reduce ? 'instant' : 'smooth' });
  };
  if (cmpSec) {
    const home = cmpSec.dataset.home;
    const shown = $$('[data-cmp-rm]', cmpSec).map(b => b.dataset.cmpRm);
    const pageSel = [home, ...shown];
    pageCmp = comparer(cmpSec, {
      sel: pageSel,
      pinned: home,
      suggested: cmpSec.dataset.peers.split(','),
      link: () => `${location.origin}${location.pathname}#compare=${pageSel.join(',')}`,
      onChange: () => history.replaceState(null, '', `${location.pathname}${location.search}#compare=${pageSel.join(',')}`),
    });
    // A shared link with any known client replaces the default peers, even when it names only this one
    const shared = [...new Set(fromHash())];
    if (shared.length) {
      getData().then(d => {
        const known = shared.filter(s => d.clients.some(c => c.slug === s));
        if (known.length) { pageSel.splice(1, Infinity, ...known.filter(s => s !== home).slice(0, MAX - 1)); pageCmp.render(); }
        cmpSec.scrollIntoView({ behavior: 'auto' });
      });
    }
    $$('[data-cmp-open]').forEach(a => a.addEventListener('click', e => {
      e.preventDefault();
      goCompare();
    }));
  }

  // ---------- command palette: Cmd/Ctrl+K anywhere, / on pages without a filter box
  const pal = $('#palette');
  const pin = $('#pal-q'), plist = $('#pal-list');
  let items = [], active = 0, shown = [];
  const repo = pal?.dataset.repo || '';
  function fuzzy(q, text) {
    if (!q) return 1;
    const t = text.toLowerCase();
    const i = t.indexOf(q);
    if (i >= 0) return 100 - i + (i === 0 || /\W/.test(t[i - 1]) ? 50 : 0);
    let j = 0, s = 0, last = -2;
    for (let k = 0; k < t.length && j < q.length; k++) if (t[k] === q[j]) { s += last === k - 1 ? 3 : 1; last = k; j++; }
    return j === q.length ? s : 0;
  }
  const hl = (text, q) => {
    if (!q) return esc(text);
    const i = text.toLowerCase().indexOf(q);
    return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
  };
  async function buildItems() {
    const d = await getData();
    const feats = d.features.filter(f => f.id !== 'protocol');
    const labels = Object.fromEntries(d.features.map(f => [f.id, f.label]));
    items = [
      ...d.clients.map(c => {
        const ys = feats.filter(f => c.cells[f.id].value === 'y');
        return { kind: 'Clients', title: c.name, sub: `${c.tier} tier · ${c.group === 'cli' ? 'CLI' : 'App or IDE'} · ${ys.length}/${feats.length} features · spec ${c.cells.protocol.value}`, key: `${c.name} ${c.slug} ${c.tier}-tier ${c.group} ${ys.map(f => labels[f.id]).join(' ')}`, href: `/clients/${c.slug}/`, logo: path(c.logo), tier: c.tier };
      }),
      ...feats.map(f => {
        const who = d.clients.filter(c => c.cells[f.id].value === 'y');
        const part = d.clients.filter(c => c.cells[f.id].value === 'p').length;
        return { kind: 'Features', title: `Who supports ${f.label}?`, sub: `${who.length} of ${d.clients.length}${part ? ` (+${part} partly)` : ''}: ${who.map(c => c.name).join(', ') || 'nobody yet'}`, key: `${f.label} ${f.id} ${f.definition}`, glyph: f.kind === 'harness' ? 'wrench' : 'check', feature: f.id, href: `/features/${f.id}/` };
      }),
      { kind: 'Actions', title: 'Every feature we check', sub: 'One page per feature, with its evidence', key: 'features all list index pages', glyph: 'check', href: '/features/' },
      { kind: 'Actions', title: 'Compare clients side by side', sub: 'Pick 2 to 4 clients', key: 'compare versus vs diff', glyph: 'columns', action: 'compare' },
      { kind: 'Actions', title: 'Download the data', sub: 'data.json, MIT licensed', key: 'json data download api', glyph: 'download', href: '/data.json' },
      { kind: 'Actions', title: 'How the tiers are scored', sub: 'Rubric and methodology', key: 'methodology rubric scoring how', glyph: 'book', href: `${repo}/blob/main/methodology/RUBRIC.md` },
      { kind: 'Actions', title: 'Fix a wrong cell', sub: 'Open a pull request with a source', key: 'contribute pull request wrong fix edit github', glyph: 'pr', href: `${repo}/blob/main/CONTRIBUTING.md` },
      { kind: 'Actions', title: 'Open the GitHub repo', sub: repo.replace('https://github.com/', ''), key: 'github star repo source', glyph: 'star', href: repo },
    ];
  }
  function renderPal() {
    const q = pin.value.trim().toLowerCase().replace(/\b([sabcd])[\s-]*tier\b/g, '$1-tier');
    // Fuzzy on the title, plain substring on the keywords, so 'tasks' does not match every long definition
    const scored = items.map(it => ({ it, s: Math.max(fuzzy(q, it.title) * 2, it.key.toLowerCase().includes(q) ? 40 : 0) })).filter(x => x.s > 0);
    if (q) scored.sort((a, b) => b.s - a.s);
    const caps = { Clients: q ? 8 : 6, Features: q ? 5 : 4, Actions: q ? 4 : 5 };
    shown = [];
    let html = '';
    for (const kind of q ? [...new Set(scored.map(x => x.it.kind))] : ['Clients', 'Features', 'Actions']) {
      const group = scored.filter(x => x.it.kind === kind).slice(0, caps[kind]);
      if (!group.length) continue;
      html += `<li class="pal-sec" role="presentation">${kind}</li>`;
      for (const { it } of group) {
        const i = shown.push(it) - 1;
        const icon = it.logo ? `<span class="lg"><img src="${esc(it.logo)}" alt=""></span>` : `<span class="gl">${featIcon(it.feature) || `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${GLYPH[it.glyph] || ''}</svg>`}</span>`;
        html += `<li class="pal-item" role="option" id="pi-${i}" data-i="${i}" aria-selected="false">${icon}<span class="tt"><b>${hl(it.title, q)}</b><small>${esc(it.sub)}</small></span>${it.tier ? `<span class="tb t-${it.tier}">${it.tier}</span>` : ''}<span class="go">↵</span></li>`;
      }
    }
    plist.innerHTML = html || `<li class="pal-empty">Nothing matches "${esc(pin.value)}". Try a client, a tier ("a tier") or a feature ("tasks").</li>`;
    setActive(0);
  }
  function setActive(i) {
    if (!shown.length) return;
    active = (i + shown.length) % shown.length;
    $$('.pal-item', plist).forEach(el => el.setAttribute('aria-selected', +el.dataset.i === active));
    const el = $(`#pi-${active}`);
    el?.scrollIntoView({ block: 'nearest' });
    pin.setAttribute('aria-activedescendant', `pi-${active}`);
  }
  function run(it, newTab) {
    if (!it) return;
    if (it.feature && setFeature && !newTab) { pal.close(); setFeature(it.feature); board.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); return; }
    if (it.action === 'compare') {
      pal.close();
      if (pageCmp) goCompare(); else if (cmpDlg) { sel.length < 2 ? (say('Tap + on two clients to compare them'), board?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' })) : openCompare(); } else location.href = '/#board';
      return;
    }
    if (newTab) open(it.href, '_blank', 'noopener'); else location.href = it.href;
  }
  async function openPal(seed = '') {
    if (!pal) return;
    if (!pal.open) pal.showModal();
    pin.value = seed;
    plist.innerHTML = '<li class="pal-empty">Loading…</li>';
    try { await buildItems(); renderPal(); } catch { plist.innerHTML = '<li class="pal-empty">Could not load the data. Check your connection.</li>'; }
    pin.focus();
  }
  if (pal) {
    pin.addEventListener('input', renderPal);
    pin.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); run(shown[active], e.metaKey || e.ctrlKey); }
    });
    plist.addEventListener('pointermove', e => { const li = e.target.closest('.pal-item'); if (li && +li.dataset.i !== active) setActive(+li.dataset.i); });
    plist.addEventListener('click', e => { const li = e.target.closest('.pal-item'); if (li) run(shown[+li.dataset.i], e.metaKey || e.ctrlKey); });
    pal.addEventListener('click', e => { if (e.target === pal) pal.close(); });
    $$('[data-palette]').forEach(b => b.addEventListener('click', () => openPal()));
  }
  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); pal?.open ? pal.close() : openPal(); return; }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); const q = $('#q'); if (q) { q.focus(); q.select(); } else openPal(); }
    if (e.key === 'Escape') hidePop();
  });

  // ---------- timelines (render/timeline.mjs), on the home page and each client page: tooltip, feature highlight, time scrubber
  for (const adoption of $$('.tl-sec')) {
    const tl = $('.tl', adoption);
    const tip = $('.tl-tip', adoption);
    const tipImg = document.createElement('img'), tipText = document.createElement('span');
    tipImg.alt = '';
    tip.append(tipImg, tipText);
    const pts = $$('.tl-pt', adoption);
    const range = $('.tl-range input', tl), label = $('.tl-date', tl), now = $('.tl-now', tl), clip = $('.tl-clip', tl);
    const legend = $$('.tl-legend a', tl);
    const sum = $('.tl-sum', tl), of = $('.tl-of', tl), undated = Number($('.tl-steps', tl)?.dataset.undated || 0);
    const days = Number(tl.dataset.days), start = Date.parse(`${tl.dataset.start}T00:00:00Z`);
    // One formatter for every frame: toLocaleDateString builds a new one on each call
    const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const fmt = d => dateFormat.format(start + d * 864e5);

    const showTip = (a, x, y) => {
      tipImg.src = `/assets/logos/${a.dataset.logo}`;
      tipText.textContent = a.dataset.tip;
      tip.hidden = false;
      const w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, x - w / 2))}px`;
      tip.style.top = `${y - h - 14 < 8 ? y + 18 : y - h - 14}px`;
    };
    const hideTip = () => { tip.hidden = true; };
    // The tooltip is fixed to the viewport, so it would float away from its point when the page scrolls
    addEventListener('scroll', hideTip, { passive: true });
    for (const a of pts) {
      // The rich tooltip replaces the native <title>, which would show a second label
      const t = $('title', a);
      if (t) { a.setAttribute('aria-label', t.textContent); t.remove(); }
      a.addEventListener('pointermove', e => showTip(a, e.clientX, e.clientY));
      a.addEventListener('pointerleave', hideTip);
      a.addEventListener('focus', () => { const r = a.getBoundingClientRect(); showTip(a, r.left + r.width / 2, r.top); });
      a.addEventListener('blur', hideTip);
    }

    // Hovering or focusing a legend entry or a point lights up that feature in both charts
    const light = f => {
      adoption.classList.toggle('dim', Boolean(f));
      for (const n of $$('[data-f]', adoption)) n.classList.toggle('hl', n.dataset.f === f);
    };
    for (const n of [...legend, ...pts]) {
      n.addEventListener('pointerenter', () => light(n.dataset.f));
      n.addEventListener('focus', () => light(n.dataset.f));
      n.addEventListener('pointerleave', () => light(null));
      n.addEventListener('blur', () => light(null));
    }

    // The announcement feed: as the date passes a release or a spec milestone, its card pops in on top of the chart.
    // The server renders the latest four as of today; each card is built from the data-card of its point
    const news = $('.tl-news', tl);
    const feed = $$('.tl-a [data-card]', tl).map(n => ({ t: Number(n.dataset.t), c: JSON.parse(n.dataset.card), n })).sort((a, b) => a.t - b.t);
    const upto = (list, d) => {
      let lo = 0, hi = list.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].t <= d) lo = m + 1; else hi = m; }
      return lo;
    };
    const svgEl = (tag, attrs) => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      return e;
    };
    const cardEl = c => {
      const li = document.createElement('li'), body = document.createElement('span'), who = document.createElement('b'), what = document.createElement('em'), note = document.createElement('small');
      li.className = c.logo ? 'tl-card' : 'tl-card spec';
      li.dataset.f = c.f;
      if (c.logo) {
        const img = document.createElement('img');
        Object.assign(img, { src: `/assets/logos/${c.logo}`, alt: '', width: 28, height: 28 });
        li.append(img);
      } else {
        const tri = svgEl('svg', { width: 28, height: 28, 'aria-hidden': 'true' });
        tri.append(svgEl('path', { d: 'M7,9h14l-7,12z', fill: c.hue }));
        li.append(tri);
      }
      const chip = svgEl('svg', { class: 'fi', 'aria-hidden': 'true', focusable: 'false', color: c.hue });
      chip.append(svgEl('use', { href: `#fi-${c.f}` }));
      who.textContent = c.who;
      what.append(chip, c.what);
      note.textContent = c.note;
      body.append(who, ` ${c.logo ? 'shipped' : 'added'} `, what, c.partly ? ' (partly)' : '', note);
      li.append(body);
      return li;
    };
    // The Web Animations API restarts a pop without the forced reflow a class toggle needs
    const ease = getComputedStyle(document.documentElement).getPropertyValue('--ease').trim() || 'ease';
    const POP = [{ transform: 'scale(.2)', easing: ease }, { transform: 'scale(2)', offset: 0.55, easing: ease }, { transform: 'scale(1)' }];
    const pop = n => { if (!reduce) for (const e of $$(':scope > circle, .tl-badge', n)) e.animate(POP, 600); };
    const SHOWN = 4;
    // Where the feed sits in the page flow (client pages, phones), it holds the tallest height it has had at this width,
    // so cards coming and going never push the chart below it
    let feedWidth = 0, feedTallest = 0;
    new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width !== feedWidth) {
        feedWidth = width;
        news.style.minHeight = '';
        feedTallest = news.offsetHeight;
      } else if (height > feedTallest) feedTallest = height;
      else return;
      news.style.minHeight = `${feedTallest}px`;
    }).observe(news);
    // The feed is redrawn rather than reordered: a card that moves counts as a layout shift, a new one does not.
    // A card still on show carries on its entrance, or fades from its old place's opacity to its new one's
    const entryOf = new WeakMap();
    [...news.children].forEach((li, i) => entryOf.set(li, feed[feed.length - 1 - i]));
    const draw = entries => news.replaceChildren(...entries.map(e => {
      const li = cardEl(e.c);
      entryOf.set(li, e);
      return li;
    }));
    const announce = (from, to) => {
      const was = upto(feed, from), is = upto(feed, to);
      if (is === was) return;
      const entries = feed.slice(Math.max(0, is - SHOWN), is).reverse();
      // Going back in time redraws the feed as it stood on that day, without the pop
      if (is < was) { draw(entries); return; }
      const before = new Map([...news.children].map(li => {
        const entering = li.getAnimations().find(a => a.animationName === 'tl-in' && a.playState === 'running');
        return [entryOf.get(li), { opacity: getComputedStyle(li).opacity, entering: entering?.currentTime }];
      }));
      draw(entries);
      for (const li of news.children) {
        const old = before.get(entryOf.get(li));
        if (!old || old.entering != null) li.classList.add('new');
        if (old?.entering != null) {
          const a = li.getAnimations().find(a => a.animationName === 'tl-in');
          if (a) a.currentTime = old.entering;
        } else if (old && !reduce) li.animate([{ opacity: old.opacity }], { duration: 300, easing: ease });
      }
      for (const e of feed.slice(Math.max(was, is - SHOWN), is)) if (e.n.matches('.tl-pt')) pop(e.n);
    };

    // The scrubber: points after the chosen day fade, lines are clipped there and the legend counts follow.
    // Marks are sorted by day, so a move only touches the ones between the old and the new day.
    // The main chart follows every frame; the home page's client by client chart below it only while it is near the screen
    const chart = within => {
      const marks = [...pts, ...$$('.tl-spec', adoption)].filter(n => tl.contains(n) === within).map(n => ({ n, t: Number(n.dataset.t), pt: n.matches('.tl-pt'), f: n.dataset.f, w: Number(n.dataset.w || 0) })).sort((a, b) => a.t - b.t);
      const cursors = $$('.tl-cursor', adoption).filter(c => tl.contains(c) === within).map(c => ({ c, l: Number(c.dataset.l), r: Number(c.dataset.r) }));
      // The server draws today with nothing faded: marks before index lit are shown, the rest faded
      return { marks, cursors, lit: marks.length };
    };
    const main = chart(true), side = chart(false);
    const own = main.marks.filter(m => m.pt);
    const counts = {};
    for (const m of own) counts[m.f] = (counts[m.f] || 0) + 1;
    let weight = own.reduce((s, m) => s + m.w, 0);
    const legendN = legend.map(a => ({ f: a.dataset.f, n: $('.tl-n', a) })).filter(x => x.n);
    const setText = (n, s) => { if (n.textContent !== s) n.textContent = s; };
    // The first day of the period shown (the period buttons): the charts map [from, days] onto the plot
    let from = 0;
    const place = (g, d) => {
      for (const { c, l, r } of g.cursors) {
        const x = String(l + (r - l) * ((d - from) / (days - from)));
        c.setAttribute('x1', x);
        c.setAttribute('x2', x);
        if (g === main) clip.setAttribute('width', x);
      }
    };
    const move = (g, d) => {
      const k = upto(g.marks, d), later = k < g.lit;
      for (let i = Math.min(k, g.lit); i < Math.max(k, g.lit); i++) {
        const m = g.marks[i];
        m.n.classList.toggle('later', later);
        // A faded release is out of reach for the pointer, so keep it out of the tab order too
        if (m.pt) later ? m.n.setAttribute('tabindex', '-1') : m.n.removeAttribute('tabindex');
        if (g === main && m.pt) { counts[m.f] += later ? -1 : 1; weight += later ? -m.w : m.w; }
      }
      g.lit = k;
      place(g, d);
    };
    let shownDay = days, sideNear = false;
    const sideBox = $('.tl-b', adoption);
    if (sideBox && side.marks.length) new IntersectionObserver(([e]) => {
      sideNear = e.isIntersecting;
      if (sideNear) move(side, shownDay);
    }, { rootMargin: '50% 0px' }).observe(sideBox);
    // Measured once and again after a resize, never inside the frame loop, which would force a layout per frame
    const scrollBox = $('.tl-a', tl), line = $('.tl-a .tl-cursor', tl), scroller = scrollBox && $('.tl-svg', scrollBox);
    let measured = null;
    const geom = () => measured ??= (() => {
      const sr = scroller.getBoundingClientRect(), br = scrollBox.getBoundingClientRect();
      return { scrolls: scrollBox.scrollWidth > scrollBox.clientWidth + 1, left: sr.left - br.left + scrollBox.scrollLeft, width: sr.width, vb: scroller.viewBox.baseVal.width, view: br.width };
    })();
    addEventListener('resize', () => { measured = null; }, { passive: true });
    const at = d => {
      if (d === shownDay) return;
      announce(shownDay, d);
      shownDay = d;
      adoption.classList.toggle('scrub', d < days);
      label.textContent = fmt(d);
      if (range.value !== String(d)) range.value = String(d);
      move(main, d);
      if (sideNear) move(side, d);
      // On a phone the chart scrolls sideways, so the date line is kept in view as it moves (sideways only)
      if (scroller && line) {
        const g = geom();
        if (g.scrolls) scrollBox.scrollLeft = g.left + (Number(line.getAttribute('x1')) / g.vb) * g.width - g.view / 2;
      }
      for (const { f, n } of legendN) setText(n, String(counts[f] || 0));
      // A client's step chart closes on its count: as of the chosen day, plus the undated cells once it reaches today
      if (sum) {
        setText(sum, String(+(weight + (d >= days ? undated : 0)).toFixed(1)));
        setText(of, `of ${of.dataset.top} ${d >= days ? 'today' : 'then'}`);
      }
      // Ties keep page order, so the latest is the last of the main chart's points shown
      const latest = own[upto(own, d) - 1]?.n;
      setText(now, latest ? `Latest: ${latest.getAttribute('aria-label')}` : 'Before the first release on the board');
    };
    // Play runs the charts from the start of the period shown to today, whatever the screen size
    const play = $('.tl-play', tl), playLabel = $('span', play);
    // A client page has a handful of releases and mostly quiet weeks, so it plays slower to give each one time
    const PLAY_MS = 'scrolly' in tl.dataset ? 30000 : 60000;
    let raf = 0, last = 0, pos = 0;
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      play.setAttribute('aria-pressed', 'false');
      idle();
    };
    const idle = () => { playLabel.textContent = shownDay < days ? 'Resume' : 'Play'; };
    const step = now => {
      // Weeks with nothing to announce pass four times faster, so the busy months get the screen time
      const next = feed[upto(feed, pos)];
      const quiet = !next || next.t - pos > 7 ? 4 : 1;
      pos = Math.min(days, pos + (Math.min(100, now - last) * (days - from) * quiet) / PLAY_MS);
      last = now;
      at(Math.round(pos));
      if (pos >= days) { stop(); return; }
      raf = requestAnimationFrame(step);
    };
    // A drag fires input several times a frame: draw the latest value once per frame
    let dragFrame = 0;
    const drawDrag = () => {
      cancelAnimationFrame(dragFrame);
      dragFrame = 0;
      at(Number(range.value));
    };
    play.addEventListener('click', () => {
      if (raf) { stop(); return; }
      // Play starts from the slider's latest value, even when its frame has not been drawn yet
      if (dragFrame) drawDrag();
      pos = shownDay >= days || shownDay < from ? from : shownDay;
      if (pos === from) at(from);
      last = performance.now();
      play.setAttribute('aria-pressed', 'true');
      playLabel.textContent = 'Pause';
      raf = requestAnimationFrame(step);
    });
    range.addEventListener('input', () => {
      stop();
      dragFrame ||= requestAnimationFrame(() => {
        drawDrag();
        if (!raf) idle();
      });
    });
    // The replay link in Recent changes jumps to the charts and plays them from the start
    for (const a of $$('[data-play]')) a.addEventListener('click', e => {
      e.preventDefault();
      stop();
      at(from);
      play.click();
      tl.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
    });

    // The home page's period buttons zoom both charts to [from, today]: marks shift and lines stretch along x by CSS
    // transform, month ticks are spaced again and each client row's badges spread again. ?from=YYYY-MM shares the view
    const zoomBtns = $$('.tl-zoom button', tl);
    let resync = () => {};
    if (zoomBtns.length) {
      const dayOf = m => Math.round((Date.parse(`${m}-01T00:00:00Z`) - start) / 864e5);
      const tOf = n => Number(n.dataset.t);
      const svgs = $$('.tl-svg', adoption).map(svg => {
        const c = $('.tl-cursor', svg), gap = Number(svg.dataset.gap || 0);
        return {
          l: Number(c.dataset.l), r: Number(c.dataset.r), gap,
          zx: $$('.tl-zx', svg),
          ticks: $$('.tl-tk', svg).sort((a, b) => tOf(a) - tOf(b)),
          fixed: $$(gap ? '.tl-spec' : '.tl-pt, .tl-spec', svg),
          rows: gap ? $$('.tl-row', svg).map(row => ({ row, marks: $$('.tl-pt', row).map(n => ({ n, t: tOf(n), x: Number(n.dataset.x) })).sort((a, b) => a.t - b.t) })) : [],
        };
      });
      // The same as spread() in render/timeline.mjs
      const spread = (xs, gap, lo, hi) => {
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
        return runs.flatMap(r => Array.from({ length: r.n }, (_, i) => first(r) + i * gap));
      };
      const shift = (n, dx) => { n.style.transform = dx ? `translate(${dx}px,0)` : ''; };
      const zoom = f => {
        from = f;
        const span = days - from;
        for (const z of svgs) {
          const w = z.r - z.l, k = days / span, x = d => z.l + (w * (d - from)) / span, x0 = d => z.l + (w * d) / days;
          for (const g of z.zx) g.style.transform = from ? `matrix(${k},0,0,1,${z.l - z.l * k - (from * w) / span},0)` : '';
          for (const n of z.fixed) {
            const t = tOf(n);
            n.classList.toggle('tl-off', t < from);
            shift(n, from && t >= from ? x(t) - x0(t) : 0);
          }
          // A tick every one, two or three months, as the server spaces the full range
          const months = Math.round(span / 30), every = months > 18 ? 3 : months > 8 ? 2 : 1;
          let i = 0, shown = 0;
          for (const n of z.ticks) {
            const on = tOf(n) >= from && i++ % every === 0;
            n.classList.toggle('tl-off', !on);
            if (on) $('text', n).classList.toggle('tl-odd', shown++ % 2 === 1);
            // A period opens on a month tick, whose label would hang off the plot's left edge
            $('text', n).setAttribute('text-anchor', from && tOf(n) === from ? 'start' : 'middle');
            shift(n, from ? x(tOf(n)) - x0(tOf(n)) : 0);
          }
          for (const { row, marks } of z.rows) {
            const lit = marks.filter(m => m.t >= from);
            const xs = from ? spread(lit.map(m => x(m.t)), z.gap, z.l + z.gap / 2, z.r + z.gap / 2) : lit.map(m => m.x);
            lit.forEach((m, j) => shift(m.n, xs[j] - m.x));
            for (const m of marks) m.n.classList.toggle('tl-off', m.t < from);
            row.classList.toggle('tl-quiet', !lit.length);
          }
        }
        // A drag frame still queued is drawn first, so the chart and the slider agree before the period applies
        if (dragFrame) drawDrag();
        range.min = String(from);
        tl.classList.toggle('zoomed', from > 0);
        for (const b of zoomBtns) b.setAttribute('aria-pressed', String(b.dataset.from ? dayOf(b.dataset.from) === from : !from));
        stop();
        if (shownDay < from) at(days);
        place(main, shownDay);
        place(side, shownDay);
        resync();
        idle();
      };
      // A period starts on the first of a month inside the range and leaves at least a fortnight to show
      const fromParam = m => {
        const d = /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? '') ? dayOf(m) : 0;
        return d > 0 && d < days - 14 ? d : 0;
      };
      for (const b of zoomBtns) b.addEventListener('click', () => {
        zoom(fromParam(b.dataset.from));
        const u = new URL(location.href);
        if (b.dataset.from) u.searchParams.set('from', b.dataset.from);
        else u.searchParams.delete('from');
        history.replaceState(history.state, '', u);
      });
      const asked = fromParam(new URLSearchParams(location.search).get('from'));
      if (asked) zoom(asked);
    }

    // On the home page, on wide screens with motion allowed, scrolling through the section plays the timeline from the start of the period to today
    if ('scrolly' in tl.dataset && matchMedia('(min-width:900px)').matches && !reduce) {
      tl.classList.add('scrolly');
      let frame = 0;
      const onScroll = () => {
        frame ||= requestAnimationFrame(() => {
          frame = 0;
          // While playing, the play button owns the date
          if (raf) return;
          const r = tl.getBoundingClientRect(), span = r.height - innerHeight;
          // Off screen, or after a jump past it, both charts show today
          if (span <= 0 || r.bottom < 0 || r.top > innerHeight) { at(days); return; }
          at(Math.round(from + Math.min(1, Math.max(0, -r.top / (span * 0.85))) * (days - from)));
        });
      };
      resync = onScroll;
      addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
  }
})();
