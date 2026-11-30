// Seasonal page logic (seasonal.html): renders seasonal.js + holiday concerts with NEW badges,
// smart search, segmented filter bar, URL sharing, and ★ going / ♥ interested.
// Reuses shared smart search & filter chrome from search-core.js (window.GRSearch).
(function () {
  const S = window.GRSearch;
  const C = (typeof CONFIG !== 'undefined' && CONFIG) || {}, NEW_DAYS = C.NEW_DAYS || 7;
  const SITE = (C.SITE_URL || location.href.split(/[?#]/)[0].replace(/[^/]*$/, '')).replace(/\/?$/, '/') + 'seasonal.html';
  const $ = s => document.querySelector(s);
  const h = S.h;
  S.safeLinks([typeof SEASONAL !== 'undefined' && SEASONAL, typeof CONCERTS !== 'undefined' && CONCERTS]);
  const initQs = new URLSearchParams(location.search), qt = initQs.get('today');
  const today = /^\d{4}-\d{2}-\d{2}$/.test(qt || '') ? qt : new Date().toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });
  const ago = d => (Date.parse(today) - Date.parse(d)) / 864e5;
  const isNew = x => x.added && ago(x.added) >= 0 && ago(x.added) < NEW_DAYS;
  const newBadge = x => isNew(x) ? '<span class="new">NEW</span>' : '';
  function newCount(n, cb) {
    const el = $('#newcount'); if (!el) return;
    el.hidden = !n;
    el.innerHTML = `<span class="new">NEW</span> <strong>${n}</strong> new listing${n === 1 ? '' : 's'} added this week <button type="button" class="b newtoggle" aria-pressed="${cb.checked}">${cb.checked ? 'Show all' : 'Show only new'}</button>`;
  }

  const KW = {
    halloween: /halloween|\bghosts?\b|haunt|spooky|\bboo\b|\btrick\b|\btreat\b|nightmare|zombie|costume|pumpkin|harryween|scream|creepy|fright|(?!between\b)\w+ween\b/i,
    thanksgiving: /thanksgiving|turkey|harvest/i,
    christmas: /christmas|xmas|holiday|santa|christkindl|\blights\b|tree lighting|enlighten|nutcracker|\bnoel\b|\byule|hanukkah|new year/i
  };
  const WIN = { halloween: d => d.slice(5) >= '09-01' && d.slice(5) <= '11-02', thanksgiving: d => d.slice(5, 7) === '11', christmas: d => d.slice(5) >= '11-01' || d.slice(5) <= '02-29' };
  function season(text, date) {
    const hits = Object.keys(KW).filter(k => KW[k].test(text));
    if (!hits.length) return null;
    if (date.slice(5, 7) === '10') return 'halloween';
    const order = ['christmas', 'thanksgiving', 'halloween'].filter(k => hits.includes(k) && WIN[k](date));
    return order[0] || 'outside';
  }
  const ALL_CONCERTS = typeof CONCERTS !== 'undefined' ? CONCERTS : [];
  const MON = 'JanFebMarAprMayJunJulAugSepOctNovDec';
  const endOf = c => { if (/^\d{4}-\d{2}-\d{2}$/.test(c.end || '')) return c.end;
    const m = /\b([A-Z][a-z]{2})\s+(\d{1,2})\s*[–-]\s*(?:([A-Z][a-z]{2})\s+)?(\d{1,2})\)\s*$/.exec(c.artist); if (!m) return c.date;
    const em = MON.indexOf(m[3] || m[1]) / 3 + 1; if (em < 1) return c.date; const y = +c.date.slice(0, 4) + (em < +c.date.slice(5, 7) ? 1 : 0);
    const e = `${y}-${String(em).padStart(2, '0')}-${String(m[4]).padStart(2, '0')}`; return e > c.date ? e : c.date; };
  const sid = e => e.c ? 'show-' + GRICS.id(e.c) : 'ev-' + GRICS.slug(e.sort + '-' + e.name);
  const events = SEASONAL.map(e => { const s = season(e.type + ' ' + e.name, e.sort); return Object.assign({}, e, { sec: s && s !== 'outside' ? s : 'other' }); });
  const concerts = ALL_CONCERTS.map(c => ({ c, sec: season(c.artist, c.date) })).filter(x => x.sec && x.sec !== 'outside' && endOf(x.c) >= today)
    .map(({ c, sec }) => ({ c, sec, type: 'Concert', name: c.artist, location: c.venue, when: `${S.fmt(c.date)} · ${c.time}`, sort: c.date, end: endOf(c) > c.date ? endOf(c) : undefined, link: c.affiliate || c.link, added: c.added }));
  const list = events.concat(concerts).sort((a, b) => a.sort.localeCompare(b.sort) || (a.c ? GRICS.startISO(a.c) : '').localeCompare(b.c ? GRICS.startISO(b.c) : ''));
  Marks.seedDemo(list.map(sid));
  const byId = id => list.find(e => sid(e) === id);
  const ymd = s => s.replace(/-/g, '');
  const nextDay = s => { const [y, m, d] = s.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + 1)); return t.toISOString().slice(0, 10).replace(/-/g, ''); };
  const PREFIX = { going: '★ Going: ', interested: '♥ Interested: ' };
  const ctitle = (e, mark) => (PREFIX[mark] || '') + e.name;
  const desc = e => `${e.type}. ${e.when}. Info: ${e.link} (confirm details with the organizer)`;
  function icsFile(e, mark) {
    const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const fold = l => { const o = []; while (l.length > 74) { o.push(l.slice(0, 74)); l = ' ' + l.slice(74); } o.push(l); return o.join('\r\n'); };
    const st = mark === 'going' ? ['STATUS:CONFIRMED', 'TRANSP:OPAQUE'] : mark === 'interested' ? ['STATUS:TENTATIVE', 'TRANSP:TRANSPARENT'] : ['TRANSP:TRANSPARENT'];
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GR Concerts//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(e.name)}`,
      'BEGIN:VEVENT', `UID:${GRICS.slug(e.sort + '-' + e.name)}@gr-seasonal`, `DTSTAMP:${ymd(e.added || e.sort)}T120000Z`,
      `DTSTART;VALUE=DATE:${ymd(e.sort)}`, `DTEND;VALUE=DATE:${nextDay(e.end || e.sort)}`, `SUMMARY:${esc(ctitle(e, mark))}`, ...st,
      `LOCATION:${esc(e.location + ', Grand Rapids, MI')}`, `DESCRIPTION:${esc(desc(e))}`, ...(e.link ? [`URL:${e.link}`] : []), 'END:VEVENT', 'END:VCALENDAR'];
    return L.map(fold).join('\r\n') + '\r\n';
  }

  const BIO = (typeof BIOS !== 'undefined' && BIOS) || {};
  const VMAP = (typeof VENUES !== 'undefined' && VENUES) || {};
  const bioKey = e => { const key = (e.c && e.c.artist) || ''; return key && BIO[key] ? key : ''; };
  const WEEKS = GRPane.weeks(today);
  const WEEK_NAME = { this: 'This Week', next: 'Next Week', later: 'Later' };
  const SEASON_LABEL = { halloween: 'Halloween', thanksgiving: 'Thanksgiving', christmas: 'Christmas & Holiday', other: 'Other Seasonal' };
  const alive = e => (e.end || e.sort) >= today;
  const eventWeeks = e => WEEKS.overlaps(e.sort, e.end || e.sort).filter(() => alive(e));
  const overlaps = (e, f, t) => e.sort <= t && (e.end || e.sort) >= f;

  const hasAnyCoords = Object.values(VMAP).some(v => v && typeof v === 'object' && Number.isFinite(v.lat) && Number.isFinite(v.lng));
  const distNoteEl = $('#f-dist-note');
  if (distNoteEl && hasAnyCoords) distNoteEl.hidden = true;

  // Map existing SEASONAL.type values into the 4 core seasonal buckets: holiday, market, lights, family
  const TYPE_BUCKETS = [
    { key: 'holiday', label: 'Holiday' },
    { key: 'market', label: 'Market' },
    { key: 'lights', label: 'Lights' },
    { key: 'family', label: 'Family' }
  ];
  const TYPE_LABEL = { holiday: 'Holiday', market: 'Market', lights: 'Lights', family: 'Family' };
  function typeBucketsOf(e) {
    if (e._tb) return e._tb;
    const tx = [e.type, e.name].filter(Boolean).join(' ');
    const famTx = [e.type, e.name, e.ages, e.when].filter(Boolean).join(' ');
    const out = [];
    if (/holiday|christmas|xmas|santa|tree|parade|tea|exhibit|new\s*year|thanksgiving|concert/i.test(tx) || e.sec === 'christmas') out.push('holiday');
    if (/market|christkindl|craft|vendor/i.test(tx)) out.push('market');
    if (/light|enlighten|lantern/i.test(tx)) out.push('lights');
    if (/family|kids?|santa|craft|parade|story|all[\s-]?ages/i.test(famTx)) out.push('family');
    return (e._tb = out);
  }

  const uniq = vals => [...new Set(vals.filter(Boolean))].sort();
  const towns = uniq(list.map(e => S.townOf(e.location, VMAP))).sort((a, b) => a === S.TOWN_UNKNOWN ? 1 : (b === S.TOWN_UNKNOWN ? -1 : a.localeCompare(b)));
  const knownTowns = towns.filter(t => t !== S.TOWN_UNKNOWN).sort((a, b) => b.length - a.length);
  const subtypes = uniq(list.map(e => e.type));
  const subtypeEl = $('#f-subtype');
  if (subtypeEl) subtypeEl.insertAdjacentHTML('beforeend', subtypes.map(t => `<option value="${h(t)}">${h(t)}</option>`).join(''));

  const townListEl = $('#f-town-list'), typeListEl = $('#f-type-list'), priceListEl = $('#f-price-list');
  if (townListEl) {
    townListEl.innerHTML = `<button type="button" class="popbtn on" data-town="" aria-pressed="true">All towns</button>` +
      towns.map(tw => `<button type="button" class="popbtn" data-town="${h(tw)}" aria-pressed="false">${h(tw)}</button>`).join('');
  }
  const suggestEl = $('#f-suggest');
  if (suggestEl) {
    const liveAll = list.filter(alive);
    const sugItems = uniq([...knownTowns, ...subtypes, ...liveAll.map(e => e.name), ...liveAll.map(e => e.location)]);
    suggestEl.innerHTML = sugItems.map(v => `<option value="${h(v)}"></option>`).join('');
  }

  function defaultSuggestions() {
    const liveAll = list.filter(alive);
    const out = [];
    for (const tb of ['market', 'lights', 'family', 'holiday']) {
      if (liveAll.some(e => typeBucketsOf(e).includes(tb))) out.push(TYPE_LABEL[tb]);
      if (out.length === 2) break;
    }
    if (out.length < 2 && subtypes[0] && !out.includes(subtypes[0])) out.push(subtypes[0]);
    if (out.length < 2) out.push('weekend');
    return out.slice(0, 2);
  }

  const SYNONYMS = {
    christmas: ['holiday', 'christmas', 'santa'], xmas: ['holiday', 'christmas', 'santa'], noel: ['holiday', 'christmas'], yule: ['holiday', 'christmas'], santa: ['holiday', 'family', 'santa'], festive: ['holiday', 'christmas'],
    market: ['market', 'holiday market', 'christmas market'], markets: ['market', 'holiday market', 'christmas market'], christkindl: ['market', 'holiday market'], shopping: ['market', 'holiday market'], vendor: ['market'], craft: ['market', 'family', 'craft'], crafts: ['market', 'family', 'craft'],
    lights: ['lights', 'holiday lights', 'enlighten'], light: ['lights', 'holiday lights'], lighting: ['lights', 'holiday lights'], enlighten: ['lights', 'holiday lights'], lantern: ['lights'],
    family: ['family', 'holiday family', 'santa', 'all ages'], kids: ['family', 'santa', 'all ages'], kid: ['family', 'santa', 'all ages'], children: ['family', 'santa', 'all ages'],
    ghost: ['ghost tour', 'halloween'], ghosts: ['ghost tour', 'halloween'], haunted: ['ghost tour', 'halloween'], spooky: ['ghost tour', 'halloween'], halloween: ['ghost tour', 'halloween']
  };
  const TYPE_PATTERNS = [
    { key: 'type', val: 'market', re: /\b(?:markets?|christkindl)\b/i },
    { key: 'type', val: 'lights', re: /\b(?:lights?|lighting)\b/i },
    { key: 'type', val: 'family', re: /\bfamily\b/i },
    { key: 'type', val: 'holiday', re: /\bholidays?\b/i }
  ];

  function idxEv(e) {
    if (e._idx) return e._idx;
    const t = S.townOf(e.location, VMAP);
    const k = bioKey(e);
    const bioText = [e.when, e.ages, k && BIO[k] && BIO[k].text].filter(Boolean).join(' ');
    const title = S.norm(e.name);
    const venueTown = S.norm(e.location + (t !== S.TOWN_UNKNOWN ? ' ' + t : ''));
    const genreCat = S.norm(e.type + ' ' + typeBucketsOf(e).join(' ') + ' ' + (SEASON_LABEL[e.sec] || ''));
    const bio = S.norm(bioText);
    const fuzzyWords = [...new Set((title + ' ' + venueTown).split(' ').filter(Boolean))];
    return (e._idx = { title, venueTown, genreCat, bio, fuzzyWords });
  }

  function eventRow(e) {
    const time = e.c ? e.c.time : '';
    const end = e.end && e.end !== e.sort ? e.end : '';
    return GRPane.rowHTML(sid(e), GRPane.timeCell(e.sort, time, end), `${h(e.name)}${newBadge(e)}`, `${h(e.location)} · ${h(e.type)}`, isNew(e) ? ' is-new' : '');
  }
  const upd = $('#updated');
  if (upd) { const latest = list.map(e => e.added).filter(Boolean).sort().pop(); if (latest) upd.textContent = 'Last updated ' + new Date(latest + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  function gcal(e, mark) {
    const q = new URLSearchParams({ action: 'TEMPLATE', text: ctitle(e, mark), dates: `${ymd(e.sort)}/${nextDay(e.end || e.sort)}`,
      ctz: 'America/Detroit', location: e.location + ', Grand Rapids, MI', details: desc(e) });
    return 'https://calendar.google.com/calendar/render?' + q;
  }
  const calLink = (e, mark) => e.c ? GRICS.google(e.c, mark) : gcal(e, mark);
  function eventDetail(e) {
    if (!e) return '';
    const id = sid(e), end = e.end && e.end !== e.sort ? e.end : '', time = e.c ? e.c.time : '';
    const key = bioKey(e), bio = key && BIO[key], aff = !!(e.c && e.c.affiliate);
    const season = SEASON_LABEL[e.sec] || '';
    const town = S.townOf(e.location, VMAP), p = S.priceInfo(e, [e.name, e.when].filter(Boolean).join(' '));
    return `<article class="read-card">
      <h2 class="read-title" id="read-title">${h(e.name)}${newBadge(e)}</h2>
      <p class="read-when"><time datetime="${h(e.sort)}">${h(GRPane.whenLine(e.sort, time, end))}</time></p>
      ${e.c ? '' : `<p class="read-extra">${h(e.when)}</p>`}
      <p class="read-place">${h(e.location)}${town !== S.TOWN_UNKNOWN ? ` · ${h(town)}` : ''}</p>
      <div class="read-maps">${GRMAP.buttons(e.location)}</div>
      <p class="read-tags"><span class="tag read-tag">${h(e.type)}</span>${season ? ` <span class="tag read-tag">${h(season)}</span>` : ''} <span class="tag read-tag">${h(p.label)}</span></p>
      ${isNew(e) ? `<p class="added-on">Added ${new Date(e.added + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</p>` : ''}
      ${GRPane.ticketsHTML(e.link, 'Tickets', aff)}
      ${GRPane.bioHTML(bio ? [{ title: key, text: bio.text, source: bio.source }] : [])}
      <div class="read-actions">${Marks.buttons(id)}<button type="button" class="b share" data-id="${id}" data-title="${h(e.name)}">Share</button>${GRPane.calHTML(id, calLink(e))}</div>
    </article>`;
  }

  const qEl = $('#f-q'), mineEl = $('#f-mine'), newEl = $('#f-new');
  const whenWrap = $('#f-when'), activeWrap = $('#f-active'), moreBtn = $('#f-more-btn');
  const chrome = S.bindChrome({
    popPairs: [
      { btn: $('#p-when-btn'), pop: $('#p-when') },
      { btn: $('#p-where-btn'), pop: $('#p-where') },
      { btn: $('#p-type-btn'), pop: $('#p-type') },
      { btn: $('#p-price-btn'), pop: $('#p-price') }
    ],
    moreBtn, drawerEl: $('#f-drawer'), backdropEl: $('#f-backdrop'), drawerCloseBtn: $('#f-drawer-close'), qEl
  });

  let whenState = '', townState = '', typeState = '', priceState = '';
  const qDriven = { town: false, price: false, type: false, when: false };
  const parseOpts = { today, knownTowns, extraMatchers: TYPE_PATTERNS };
  let lastParsed = S.parseQuery('', parseOpts);

  const setWhenUI = val => { whenState = val || ''; S.setGroupUI(whenWrap, 'when', whenState); };
  const setTownUI = val => { townState = val || ''; S.setGroupUI(townListEl, 'town', townState); };
  const setPriceUI = val => { priceState = val || ''; S.setGroupUI(priceListEl, 'price', priceState); };

  function renderTypeOptions(baseList, activeType) {
    if (!typeListEl) return;
    typeListEl.innerHTML =
      `<button type="button" class="popbtn${!activeType ? ' on' : ''}" data-type="" aria-pressed="${!activeType}">All types (${baseList.length})</button>` +
      TYPE_BUCKETS.map(tb => {
        const n = baseList.filter(e => typeBucketsOf(e).includes(tb.key)).length;
        const on = activeType === tb.key;
        return `<button type="button" class="popbtn${on ? ' on' : ''}" data-type="${tb.key}" aria-pressed="${on}">${tb.label} (${n})</button>`;
      }).join('');
  }

  let pane, booted = false, lockWeek = false, syncingUrl = false;
  function applyFromUrl() {
    const p = new URLSearchParams(location.search);
    Object.keys(qDriven).forEach(k => { qDriven[k] = false; });
    if (qEl) qEl.value = p.get('q') || '';
    const rawWhen = (p.get('when') || '').toLowerCase();
    setWhenUI(['tonight', 'weekend', 'next7'].includes(rawWhen) ? rawWhen : '');
    const rawTown = (p.get('town') || '').toLowerCase();
    setTownUI(towns.find(tw => tw.toLowerCase() === rawTown) || '');
    const rawType = (p.get('type') || '').toLowerCase();
    typeState = TYPE_LABEL[rawType] ? rawType : '';
    S.setSelectIfValid(subtypeEl, p.get('subtype'), true);
    const rawPrice = (p.get('price') || (p.get('free') === '1' ? 'free' : '')).toLowerCase();
    setPriceUI(['free', 'under20', 'unknown'].includes(rawPrice) ? rawPrice : '');
    S.setSelectIfValid(mineEl, p.get('mine'), true);
    if (newEl) newEl.checked = p.get('new') === '1';
    const wk = (p.get('week') || '').toLowerCase();
    if (pane && ['this', 'next', 'later'].includes(wk) && pane.week() !== wk) pane.setWeek(wk);
  }
  function syncUrl(push) {
    if (syncingUrl) return;
    const p = new URLSearchParams(location.search);
    const setOrDel = (k, v) => { if (v) p.set(k, v); else p.delete(k); };
    setOrDel('q', qEl ? qEl.value.trim() : '');
    setOrDel('when', whenState);
    setOrDel('town', townState);
    setOrDel('type', typeState);
    setOrDel('subtype', subtypeEl ? subtypeEl.value : '');
    setOrDel('price', priceState);
    p.delete('free');
    setOrDel('mine', mineEl ? mineEl.value : '');
    setOrDel('new', newEl && newEl.checked ? '1' : '');
    const wk = pane ? pane.week() : 'this';
    setOrDel('week', (!range() && !whenState && wk && wk !== 'this') ? wk : '');
    const qsStr = p.toString();
    const nextUrl = location.pathname + (qsStr ? '?' + qsStr : '') + location.hash;
    const curUrl = location.pathname + location.search + location.hash;
    if (nextUrl === curUrl) return;
    syncingUrl = true;
    try { history[push ? 'pushState' : 'replaceState'](null, '', nextUrl); } finally { syncingUrl = false; }
  }

  function syncQueryToControls(parsed) {
    if (parsed.town && (!townState || qDriven.town)) { setTownUI(parsed.town); qDriven.town = true; }
    else if (!parsed.town && qDriven.town) { setTownUI(''); qDriven.town = false; }
    if (parsed.price && (!priceState || qDriven.price)) { setPriceUI(parsed.price); qDriven.price = true; }
    else if (!parsed.price && qDriven.price) { setPriceUI(''); qDriven.price = false; }
    const qType = parsed.extra && parsed.extra.type;
    if (qType && (!typeState || qDriven.type)) { typeState = qType; qDriven.type = true; }
    else if (!qType && qDriven.type) { typeState = ''; qDriven.type = false; }
    if (parsed.whenKey && (!whenState || qDriven.when)) { setWhenUI(parsed.whenKey); qDriven.when = true; }
    else if (!parsed.whenKey && qDriven.when) { setWhenUI(''); qDriven.when = false; }
  }

  function updateToolbarLabels(shortDateLabel, moreCount) {
    const wb = $('#p-when-btn'), wh = $('#p-where-btn'), tb = $('#p-type-btn'), pb = $('#p-price-btn');
    if (wb) { wb.textContent = (shortDateLabel || 'When') + ' ▾'; wb.setAttribute('aria-label', shortDateLabel ? `When: ${shortDateLabel}` : 'When'); wb.classList.toggle('on', !!shortDateLabel); }
    if (wh) { wh.textContent = (townState || 'Where') + ' ▾'; wh.setAttribute('aria-label', townState ? `Where: ${townState}` : 'Where'); wh.classList.toggle('on', !!townState); }
    if (tb) {
      const lbl = TYPE_LABEL[typeState] || '';
      tb.textContent = (lbl || 'Type') + ' ▾'; tb.setAttribute('aria-label', lbl ? `Type: ${lbl}` : 'Type'); tb.classList.toggle('on', !!lbl);
    }
    if (pb) {
      const pl = priceState === 'free' ? 'Free' : (priceState === 'under20' ? 'Under $20' : (priceState === 'unknown' ? 'Unknown' : ''));
      pb.textContent = (pl || 'Price') + ' ▾'; pb.setAttribute('aria-label', pl ? `Price: ${pl}` : 'Price'); pb.classList.toggle('on', !!priceState);
    }
    if (moreBtn) { moreBtn.textContent = moreCount ? `More (${moreCount})` : 'More filters'; moreBtn.setAttribute('aria-label', moreCount ? `More filters (${moreCount} active)` : 'More filters'); moreBtn.classList.toggle('on', moreCount > 0); }
  }

  function render(urlMode) {
    const rawQ = qEl ? qEl.value.trim() : '';
    const parsed = S.parseQuery(rawQ, parseOpts);
    lastParsed = parsed;
    syncQueryToControls(parsed);

    const tw = townState || parsed.town;
    const tp = typeState || (parsed.extra && parsed.extra.type) || '';
    const sub = subtypeEl ? subtypeEl.value : '';
    const pr = priceState || parsed.price, mine = mineEl.value, nw = newEl.checked;
    const qNorm = S.norm(parsed.remainder), qToks = S.tokens(parsed.remainder);

    const townOk = e => !tw || S.townOf(e.location, VMAP) === tw;
    const typeOk = e => !tp || typeBucketsOf(e).includes(tp);
    const subOk = e => !sub || e.type === sub;
    const priceOk = e => S.priceMatch(S.priceInfo(e, [e.name, e.when].filter(Boolean).join(' ')), pr);
    const nonTypeOk = e => townOk(e) && subOk(e) && priceOk(e) && Marks.match(sid(e), mine) && (!nw || isNew(e));
    const nonNewOk = e => townOk(e) && typeOk(e) && subOk(e) && priceOk(e) && Marks.match(sid(e), mine);
    const structOk = e => nonNewOk(e) && (!nw || isNew(e));

    const customRg = range();
    const shortRg = !customRg && whenState ? S.shortcutRange(today, whenState) : null;
    const typedRg = !customRg && !shortRg && parsed.range ? { range: parsed.range, label: parsed.dateLabel, short: parsed.dateShort } : null;
    const activeRg = customRg || (shortRg && shortRg.range) || (typedRg && typedRg.range) || null;
    const activeLabel = customRg ? `${md(customRg[0])} to ${md(customRg[1])}` : (shortRg ? shortRg.label : (typedRg ? typedRg.label : ''));
    const shortDateLabel = customRg ? (customRg[0] === customRg[1] ? S.fmtShort(customRg[0]) : `${S.fmtShort(customRg[0])}–${S.fmtShort(customRg[1])}`) : (shortRg ? shortRg.short : (typedRg ? typedRg.short : ''));
    const inR = !!activeRg, wk = pane.week();
    const hasFilter = !!(tw || tp || sub || pr || mine || nw || qToks.length || whenState || typedRg || customRg);

    const matchWith = (pool, pred, allowFuzzy) => {
      const out = [];
      if (!qToks.length) {
        for (const e of pool) if (pred(e)) out.push({ e, sc: 1 });
        return out;
      }
      for (const e of pool) {
        if (!pred(e)) continue;
        const sc = S.scoreItem(idxEv(e), qToks, qNorm, SYNONYMS, allowFuzzy);
        if (sc) out.push({ e, sc });
      }
      return out;
    };

    const live = list.filter(alive);
    const all = inR ? live.filter(e => overlaps(e, activeRg[0], activeRg[1])) : live.filter(e => eventWeeks(e).includes(wk));
    let scored = matchWith(all, structOk, false), usedFuzzy = false;
    if (!scored.length && qToks.length) {
      scored = matchWith(all, structOk, true);
      if (scored.length) usedFuzzy = true;
    }
    const typeBase = matchWith(all, nonTypeOk, usedFuzzy).map(x => x.e);
    const counts = {
      this: matchWith(live.filter(e => eventWeeks(e).includes('this')), structOk, usedFuzzy).length,
      next: matchWith(live.filter(e => eventWeeks(e).includes('next')), structOk, usedFuzzy).length,
      later: matchWith(live.filter(e => eventWeeks(e).includes('later')), structOk, usedFuzzy).length
    };

    if (!booted) {
      booted = true;
      if (!inR && !location.hash && !scored.length && !initQs.get('week')) {
        const jump = ['this', 'next', 'later'].find(w => counts[w]);
        if (jump && jump !== wk) { pane.setWeek(jump); render(false); return; }
      }
    }

    updateToolbarLabels(shortDateLabel, [sub, mine, nw ? '1' : ''].filter(Boolean).length);
    renderTypeOptions(typeBase, tp);
    const tags = [];
    if (whenState) tags.push({ key: 'when', label: S.shortcutRange(today, whenState).label });
    else if (customRg || typedRg) tags.push({ key: 'date', label: activeLabel });
    if (tw) tags.push({ key: 'town', label: tw });
    if (tp) tags.push({ key: 'type', label: TYPE_LABEL[tp] });
    if (sub) tags.push({ key: 'subtype', label: sub });
    if (pr) tags.push({ key: 'price', label: pr === 'free' ? 'Free' : (pr === 'under20' ? 'Under $20' : 'Price unknown') });
    if (nw) tags.push({ key: 'new', label: 'New only' });
    if (mine) tags.push({ key: 'mine', label: mine === 'going' ? 'Going' : (mine === 'interested' ? 'Interested' : 'My events') });
    if (qToks.length) tags.push({ key: 'q', label: `“${parsed.remainder}”` });
    S.renderActiveTags(activeWrap, tags);

    const dateScoped = inR ? live.filter(e => overlaps(e, activeRg[0], activeRg[1])) : live;
    const newFilteredCount = matchWith(dateScoped, nonNewOk, usedFuzzy).filter(x => isNew(x.e)).length;
    newCount(newFilteredCount, newEl);

    $('.subtitle').textContent = inR ? (customRg ? `Events from ${activeLabel}` : `Seasonal, ${activeLabel}`) : `Seasonal, ${WEEK_NAME[wk]}`;
    const note = $('#list-note'), fuzzyTag = usedFuzzy ? ' (close spelling matches)' : '';
    if (inR) {
      note.hidden = false;
      const span = activeRg[0] === activeRg[1] ? md(activeRg[0]) : `${md(activeRg[0])} to ${md(activeRg[1])}`;
      note.textContent = `${scored.length} event${scored.length === 1 ? '' : 's'}${fuzzyTag}` + (scored.length < all.length ? ` (of ${all.length}, filters on)` : '') + ` for ${activeLabel} (${span})`;
    } else if (hasFilter) {
      note.hidden = false;
      note.textContent = `${scored.length} event${scored.length === 1 ? '' : 's'}${fuzzyTag} (of ${all.length}) in ${WEEK_NAME[wk]}`;
    } else { note.hidden = true; note.textContent = ''; }

    const windowStart = inR ? activeRg[0] : WEEKS.ranges[wk][0];
    scored.sort((a, b) => a.sc - b.sc || GRPane.anchorDate(a.e.sort, a.e.end || a.e.sort, windowStart, today).localeCompare(GRPane.anchorDate(b.e.sort, b.e.end || b.e.sort, windowStart, today)) || a.e.sort.localeCompare(b.e.sort) || a.e.name.localeCompare(b.e.name));
    const ordered = scored.map(x => x.e);
    const agenda = $('#agenda');
    const dateOfEv = e => GRPane.anchorDate(e.sort, e.end || e.sort, windowStart, today);
    if (ordered.length) {
      S.fillAgenda(agenda, ordered, dateOfEv, eventRow, today, {
        hash: location.hash,
        idOf: sid,
        onDone: () => pane.afterRender(ordered.map(sid))
      });
    } else {
      S.cancelFill(agenda);
      agenda.style.minHeight = '';
      const otherMatched = inR ? matchWith(live, structOk, true).map(x => x.e) : [];
      const near = inR ? S.nearestDates(today, activeRg[0], otherMatched, e => e.sort, e => e.end || e.sort) : [];
      const hasOtherFilters = !!(tw || tp || sub || pr || mine || nw || qToks.length);
      let html = '';
      if (inR && hasOtherFilters && !near.length) html = '<p class="few">No events match these filters.</p>';
      else if (inR && near.length) {
        html = `<p class="few">Nothing that day; nearest events are…</p><div class="empty-actions" role="group" aria-label="Nearest event dates">` +
          near.map(n => `<button type="button" class="popbtn" data-near-date="${h(n.date)}">${h(S.fmt(n.date))} (${n.count})</button>`).join('') + `</div>`;
      } else {
        const emptyMsg = all.length ? 'No events match these filters.' : (inR ? 'No seasonal events listed in those dates yet. We add new ones as they\'re announced, so check back soon.' : (wk === 'this' ? 'No seasonal events this week.' : wk === 'next' ? 'No seasonal events next week.' : 'Nothing listed later yet.'));
        html = `<p class="few">${emptyMsg}</p>`;
      }
      if (qToks.length) {
        const dym = S.bestDidYouMean(parsed.remainder, live.flatMap(e => [e.name, e.location, e.type]));
        if (dym.length) {
          html += `<p class="few">Did you mean…</p><div class="empty-actions" role="group" aria-label="Did you mean">` +
            dym.map(s => `<button type="button" class="popbtn" data-suggest="${h(s)}">${h(s)}</button>`).join('') + `</div>`;
        }
      }
      const sugs = defaultSuggestions();
      html += `<div class="empty-actions" role="group" aria-label="Recovery actions">` +
        (hasFilter ? `<button type="button" class="popbtn" data-reset="1">Clear filters</button>` : '') +
        sugs.map(s => `<button type="button" class="popbtn" data-try="${h(s)}">Try: ${h(s)}</button>`).join('') + `</div>`;
      agenda.innerHTML = html;
    }

    pane.setCounts(counts);
    pane.afterRender(ordered.map(sid));
    if (urlMode === 'push') syncUrl(true);
    else if (urlMode === 'replace') syncUrl(false);
  }

  function clearAll() {
    Object.keys(qDriven).forEach(k => { qDriven[k] = false; });
    setTownUI(''); setPriceUI(''); setWhenUI(''); typeState = '';
    if (subtypeEl) subtypeEl.value = '';
    mineEl.value = ''; newEl.checked = false;
    if (qEl) qEl.value = '';
    if (range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; }
    chrome.closePopovers(false);
    render('push');
  }

  const DR = DateRange.init({ today, lastDate: list.map(e => e.end || e.sort).sort().pop(), onChange: () => { if (range() && whenState) { setWhenUI(''); qDriven.when = false; } chrome.closePopovers(true); render('replace'); }, toast: m => toast(m) }), range = DR.range, md = DR.md;
  pane = GRPane.attach({
    weekOf: id => { const e = byId(id); const ws = e && eventWeeks(e); return ws && ws[0] || null; },
    inRange: () => !!(range() || whenState),
    clearRange() { lockWeek = true; if (range()) $('#r-back').click(); if (whenState) { setWhenUI(''); qDriven.when = false; } lockWeek = false; },
    render: () => render('push'),
    detail: id => eventDetail(byId(id)),
    emptyDetail: () => `<p class="read-empty">${(range() || whenState) ? 'Nothing in those dates to open.' : 'Nothing to open ' + WEEK_NAME[pane.week()].toLowerCase() + '.'}</p>`,
    listLabel: () => (range() || whenState) ? 'Events in the selected dates' : WEEK_NAME[pane.week()] + ' events'
  });

  $('#r-back').addEventListener('click', () => { if (!lockWeek) pane.setWeek('this'); }, true);
  [subtypeEl, mineEl, newEl].forEach(x => x && x.addEventListener('change', () => render('push')));
  if (qEl) {
    qEl.addEventListener('input', () => render('replace'));
    qEl.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') syncUrl(true);
      else if (ev.key === 'Escape' && qEl.value) { qEl.value = ''; render('push'); }
    });
  }
  if (whenWrap) {
    whenWrap.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-when]'); if (!b) return;
      const next = whenState === b.dataset.when ? '' : b.dataset.when;
      qDriven.when = false;
      if (!next && qEl && lastParsed.matched.date) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.date);
      if (next && range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; }
      setWhenUI(next); chrome.closePopovers(true); render('push');
    });
  }
  if (townListEl) {
    townListEl.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-town]'); if (!b) return;
      const next = townState === b.dataset.town ? '' : b.dataset.town;
      qDriven.town = false;
      if (!next && qEl && lastParsed.matched.town) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.town);
      setTownUI(next); chrome.closePopovers(true); render('push');
    });
  }
  if (typeListEl) {
    typeListEl.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-type]'); if (!b) return;
      const next = typeState === b.dataset.type ? '' : b.dataset.type;
      qDriven.type = false;
      if (!next && qEl && lastParsed.matched.type) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.type);
      typeState = next; chrome.closePopovers(true); render('push');
    });
  }
  if (priceListEl) {
    priceListEl.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-price]'); if (!b) return;
      const next = priceState === b.dataset.price ? '' : b.dataset.price;
      qDriven.price = false;
      if (!next && qEl && lastParsed.matched.price) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.price);
      setPriceUI(next); chrome.closePopovers(true); render('push');
    });
  }
  if (activeWrap) {
    activeWrap.addEventListener('click', ev => {
      if (ev.target.closest('button[data-reset]')) { clearAll(); return; }
      const b = ev.target.closest('button[data-drop]'); if (!b) return;
      const k = b.dataset.drop;
      if (k === 'when') { setWhenUI(''); qDriven.when = false; if (qEl && lastParsed.matched.date) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.date); }
      else if (k === 'date') { if (range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; } if (qEl && lastParsed.matched.date) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.date); }
      else if (k === 'town') { setTownUI(''); qDriven.town = false; if (qEl && lastParsed.matched.town) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.town); }
      else if (k === 'type') { typeState = ''; qDriven.type = false; if (qEl && lastParsed.matched.type) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.type); }
      else if (k === 'subtype' && subtypeEl) subtypeEl.value = '';
      else if (k === 'price') { setPriceUI(''); qDriven.price = false; if (qEl && lastParsed.matched.price) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.price); }
      else if (k === 'mine') mineEl.value = '';
      else if (k === 'new') newEl.checked = false;
      else if (k === 'q' && qEl) qEl.value = S.removePhrase(qEl.value, lastParsed.remainder);
      render('push');
    });
  }
  $('#f-clear').addEventListener('click', () => { clearAll(); chrome.setDrawer(false); });
  $('#f-copy-link') && $('#f-copy-link').addEventListener('click', async () => {
    syncUrl(false);
    const url = location.href;
    try { await navigator.clipboard.writeText(url); toast('Search link copied!'); }
    catch (e) { window.prompt('Copy this search link:', url); }
  });
  $('#agenda').addEventListener('click', ev => {
    const tryBtn = ev.target.closest('button[data-try]');
    if (tryBtn) {
      Object.keys(qDriven).forEach(k => { qDriven[k] = false; });
      setTownUI(''); setPriceUI(''); setWhenUI(''); typeState = '';
      if (subtypeEl) subtypeEl.value = '';
      mineEl.value = ''; newEl.checked = false;
      if (range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; }
      if (qEl) qEl.value = tryBtn.dataset.try;
      render('push'); return;
    }
    const sug = ev.target.closest('button[data-suggest]');
    if (sug && qEl) { qEl.value = sug.dataset.suggest; render('push'); return; }
    const near = ev.target.closest('button[data-near-date]');
    if (near) {
      const iso = near.dataset.nearDate;
      if (whenState) { setWhenUI(''); qDriven.when = false; }
      if (range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; }
      if (qEl) {
        const keep = [lastParsed.matched.price, lastParsed.matched.town, lastParsed.matched.type, lastParsed.remainder].filter(Boolean).join(' ');
        qEl.value = (keep ? keep + ' ' : '') + S.fmtShort(iso);
      }
      render('push'); return;
    }
    if (ev.target.closest('button[data-reset]')) clearAll();
  });
  $('#newcount') && $('#newcount').addEventListener('click', ev => { if (ev.target.closest('.newtoggle')) { newEl.checked = !newEl.checked; render('push'); } });
  window.addEventListener('popstate', () => { applyFromUrl(); render(false); });

  applyFromUrl();
  render(false);
  S.warmInIdle(list, idxEv);
  S.loadAfterPaint('bios.js', () => { list.forEach(e => { delete e._idx; }); });
  syncUrl(false);
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2500); }
  const gcalFix = ev => { const a = ev.target.closest('a.gcal'); if (!a || !a.dataset.id) return; const e = byId(a.dataset.id); if (e) a.href = calLink(e, Marks.state(a.dataset.id)); };
  document.addEventListener('click', gcalFix, true); document.addEventListener('auxclick', gcalFix, true); document.addEventListener('contextmenu', gcalFix, true);
  document.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return; const id = b.dataset.id;
    if (Marks.handle(b)) {
      if (mineEl.value) render(false);
    } else if (b.classList.contains('share')) {
      const url = SITE + '#' + id, title = b.dataset.title;
      if (navigator.share) { try { await navigator.share({ title, text: title + ' — Grand Rapids Happenings', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(url); toast('Link copied!'); } catch (e) { window.prompt('Copy this link:', url); }
    } else if (b.classList.contains('ics')) {
      const e = byId(id); if (!e) return;
      const blob = new Blob([e.c ? GRICS.calendar([e.c], e.c.artist, Marks.state(id)) : icsFile(e, Marks.state(id))], { type: 'text/calendar' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = id + '.ics';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });
  { const base = (C.SITE_URL || location.href.split(/[?#]/)[0].replace(/[^/]*$/,'')).replace(/\/?$/,'/'), feed = base + 'seasonal.ics', wc = feed.replace(/^https?:/, 'webcal:');
    const w = document.getElementById('sub-webcal'), g = document.getElementById('sub-google'), u = document.getElementById('sub-url');
    if (w) w.href = wc; if (g) g.href = 'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent(wc); if (u) u.textContent = feed; }
})();
