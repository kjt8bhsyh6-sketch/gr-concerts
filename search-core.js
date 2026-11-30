// Shared smart search, mixed-query parser, typo tolerance, and filter-bar chrome.
// Reused by index.html (app.js), sports.html (sports-app.js), and seasonal.html (seasonal-app.js).
(function (root) {
  'use strict';
  const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const norm = s => String(s || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`´]s\b/g, '')
    .replace(/['’`´.]/g, '')
    .replace(/\bsaint\b/g, 'st')
    .replace(/[^a-z0-9]+/g, ' ').trim();

  const STOPWORDS = /^(?:and|the|a|an|of|at|in|on|with|for)$/;
  const tokens = s => {
    const n = norm(s);
    return n ? n.split(' ').filter(w => w && !STOPWORDS.test(w)) : [];
  };
  function removePhrase(raw, phrase) {
    if (!phrase) return String(raw || '').trim();
    return String(raw || '')
      .replace(new RegExp('(?:^|\\b)' + escRe(phrase).replace(/\s+/g, '\\s+') + '(?:\\b|$)', 'i'), ' ')
      .replace(/\s+/g, ' ').trim();
  }

  // ---- date helpers (UTC noon math avoids DST shifts) ----
  function addDays(iso, n) {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function daysBetween(a, b) {
    return Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5);
  }
  function dow(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }
  const fmt = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const fmtShort = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  function shortcutRange(today, key) {
    if (key === 'tonight') return { range: [today, today], label: 'Tonight', short: 'Tonight' };
    if (key === 'next7') return { range: [today, addDays(today, 6)], label: 'Next 7 days', short: 'Next 7d' };
    if (key === 'weekend') {
      const d = dow(today);
      const startOff = d === 0 ? 0 : (d === 6 ? 0 : 5 - d);
      const endOff = d === 0 ? 0 : 7 - d;
      return { range: [addDays(today, startOff), addDays(today, endOff)], label: 'This weekend', short: 'Weekend' };
    }
    return null;
  }

  const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
  const DAYS = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };

  // ---- derived facts strictly from existing data (never guessed) ----
  const TOWN_UNKNOWN = 'Town not listed';
  const MI_TOWN_TAIL_RE = /,\s*([^,]+?),\s*(?:MI|Michigan)\b/i;
  function townOf(venue, vmap) {
    const map = vmap || (typeof VENUES !== 'undefined' && VENUES) || {};
    const entry = map[venue];
    if (entry && typeof entry === 'object' && (entry.town || entry.city)) {
      return String(entry.town || entry.city).trim() || TOWN_UNKNOWN;
    }
    const addr = typeof entry === 'string' ? entry : (entry && entry.address) || '';
    const m1 = MI_TOWN_TAIL_RE.exec(addr);
    if (m1) return m1[1].trim();
    const m2 = MI_TOWN_TAIL_RE.exec(String(venue || ''));
    if (m2) return m2[1].trim();
    return TOWN_UNKNOWN;
  }

  const FREE_RE = /\((?:[^)]*\b(?:free|no\s+cover)\b[^)]*)\)|(?:^|[·•|–—-]\s*)free\b(?!\s+(?:parking|shuttle|wifi|wi-fi))|\bfree\s+(?:admission|entry|event|concert|show|community|music|for\s+all)\b|\bno\s+cover\b/i;
  function priceInfo(item, extraText) {
    if (!item) return { kind: 'unknown', amount: null, label: 'Price unknown' };
    if (item.free === true) return { kind: 'free', amount: 0, label: 'Free (stated)' };
    if (typeof item.price === 'number' && Number.isFinite(item.price)) {
      return item.price === 0 ? { kind: 'free', amount: 0, label: 'Free (stated)' } : { kind: 'paid', amount: item.price, label: `$${item.price} (stated)` };
    }
    const src = [item.price, item.admission, extraText].filter(Boolean).join(' ');
    if (FREE_RE.test(src)) return { kind: 'free', amount: 0, label: 'Free (stated)' };
    const dm = /\$\s*(\d+(?:\.\d{1,2})?)/.exec(src);
    if (dm) {
      const amt = parseFloat(dm[1]);
      return amt === 0 ? { kind: 'free', amount: 0, label: 'Free (stated)' } : { kind: 'paid', amount: amt, label: `$${dm[1]} (stated)` };
    }
    return { kind: 'unknown', amount: null, label: 'Price unknown' };
  }
  function priceMatch(info, pr) {
    if (!pr) return true;
    if (pr === 'free') return info.kind === 'free';
    if (pr === 'under20') return info.amount !== null && info.amount < 20;
    if (pr === 'unknown') return info.kind === 'unknown';
    return true;
  }
  function ageInfo(item, extraText) {
    const src = [item && item.age, item && item.ages, extraText].filter(Boolean).join(' ');
    if (/\ball[\s-]?ages\b/i.test(src)) return { code: 'all-ages', label: 'All ages (stated)' };
    if (/\b21\s*\+/i.test(src)) return { code: '21+', label: '21+ (stated)' };
    if (/\b18\s*\+/i.test(src)) return { code: '18+', label: '18+ (stated)' };
    return { code: 'not-stated', label: 'Age not stated' };
  }

  // ---- Damerau-Levenshtein typo tolerance & tiered scoring ----
  function editDist(a, b, maxD) {
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > maxD) return maxD + 1;
    if (a === b) return 0;
    const d = Array.from({ length: la + 1 }, () => new Array(lb + 1));
    for (let i = 0; i <= la; i++) d[i][0] = i;
    for (let j = 0; j <= lb; j++) d[0][j] = j;
    for (let i = 1; i <= la; i++) {
      let rowMin = maxD + 1;
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          v = Math.min(v, d[i - 2][j - 2] + 1);
        }
        d[i][j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > maxD) return maxD + 1;
    }
    return d[la][lb];
  }
  const maxErr = w => w.length >= 5 ? 2 : (w.length >= 3 ? 1 : 0);
  function fuzzyWordIn(tok, words) {
    const lim = maxErr(tok);
    if (!lim) return words.some(w => w === tok || w.startsWith(tok));
    return words.some(w => w.includes(tok) || editDist(tok, w, lim) <= lim);
  }

  // Tiered ranking: 1=exact title, 2=venue/town, 3=genre/category or synonym (genre/category ONLY), 4=bio, 5=fuzzy
  function scoreItem(ix, qToks, rawPhrase, synonyms, allowFuzzy) {
    if (!qToks.length) return 1;
    if (qToks.every(tok => ix.title.includes(tok))) return 1;
    const tv = ix.title + ' ' + ix.venueTown;
    if (qToks.every(tok => tv.includes(tok))) return 2;
    const syn = synonyms || {};
    const phraseSyns = syn[rawPhrase] || null;
    if (phraseSyns && phraseSyns.some(s => ix.genreCat.includes(s))) return 3;
    const tokGenreSyn = tok => tv.includes(tok) || ix.genreCat.includes(tok) || (syn[tok] && syn[tok].some(s => ix.genreCat.includes(s)));
    if (qToks.every(tokGenreSyn)) return 3;
    const allLit = tv + ' ' + ix.genreCat + ' ' + ix.bio;
    if (qToks.every(tok => allLit.includes(tok))) return 4;
    if (allowFuzzy && qToks.every(tok => fuzzyWordIn(tok, ix.fuzzyWords))) return 5;
    return 0;
  }

  function bestDidYouMean(remRaw, candidateLabels) {
    const qn = norm(remRaw);
    if (!qn || qn.length < 3) return [];
    const qToks = tokens(remRaw);
    if (!qToks.length) return [];
    const cands = new Map();
    (candidateLabels || []).forEach(lbl => {
      if (lbl && !cands.has(lbl)) cands.set(lbl, norm(lbl));
    });
    const scored = [];
    for (const [label, nl] of cands.entries()) {
      const words = nl.split(' ').filter(Boolean);
      let total = 0, matchedCount = 0;
      for (const t of qToks) {
        const lim = t.length >= 5 ? 3 : (t.length >= 3 ? 1 : 0);
        let best = lim + 1;
        for (const w of words) {
          const d = w.includes(t) ? 0 : editDist(t, w, lim);
          if (d < best) best = d;
        }
        if (best <= lim) { matchedCount++; total += best; }
      }
      if (matchedCount === qToks.length) scored.push({ label, score: total, lenDiff: Math.abs(nl.length - qn.length) });
    }
    scored.sort((a, b) => a.score - b.score || a.lenDiff - b.lenDiff || a.label.localeCompare(b.label));
    return scored.slice(0, 3).map(x => x.label);
  }

  function nearestDates(today, targetIso, pool, getStart, getEnd) {
    const byDate = new Map();
    (pool || []).forEach(item => {
      const start = getStart(item), end = getEnd(item);
      if (end < today) return;
      const d = start >= today ? start : today;
      byDate.set(d, (byDate.get(d) || 0) + 1);
    });
    return [...byDate.entries()]
      .map(([date, count]) => ({ date, count, dist: Math.abs(daysBetween(date, targetIso)) }))
      .sort((a, b) => a.dist - b.dist || a.date.localeCompare(b.date))
      .slice(0, 3);
  }

  // ---- mixed-query parser ----
  function parseQuery(raw, opts) {
    const o = opts || {};
    const today = o.today;
    const knownTowns = o.knownTowns || [];
    const catPatterns = o.catPatterns || [];
    const presentCats = o.presentCats || null;
    const extraMatchers = o.extraMatchers || [];
    let text = String(raw || '').trim();
    let range = null, dateLabel = '', dateShort = '', whenKey = '', town = '', price = '', age = '', cat = '';
    const extra = {};
    const matched = { date: '', town: '', price: '', age: '', cat: '' };
    const strip = (re, kind, fn) => {
      const m = re.exec(text);
      if (!m) return false;
      const res = fn(m);
      if (!res) return false;
      if (kind) matched[kind] = m[0];
      text = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
      return true;
    };

    strip(/\b(on|this|next)\s+weekend\b/i, 'date', m => {
      const base = shortcutRange(today, 'weekend');
      if (m[1].toLowerCase() === 'next') {
        range = [addDays(base.range[0], 7), addDays(base.range[1], 7)];
        dateLabel = 'Next weekend'; dateShort = 'Next wknd';
      } else {
        range = base.range; dateLabel = base.label; dateShort = base.short; whenKey = 'weekend';
      }
      return true;
    });
    if (!range) strip(/\bnext\s+7\s+days?\b|\bnext\s+seven\s+days?\b/i, 'date', () => {
      const r = shortcutRange(today, 'next7'); range = r.range; dateLabel = r.label; dateShort = r.short; whenKey = 'next7'; return true;
    });
    if (!range) strip(/\b(?:tonight|today)\b/i, 'date', () => {
      const r = shortcutRange(today, 'tonight'); range = r.range; dateLabel = r.label; dateShort = r.short; whenKey = 'tonight'; return true;
    });
    if (!range) strip(/\btomorrow\b/i, 'date', () => {
      const t = addDays(today, 1); range = [t, t]; dateLabel = 'Tomorrow'; dateShort = 'Tomorrow'; return true;
    });
    if (!range) strip(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i, 'date', m => {
      const mo = MONTHS[m[1].toLowerCase()], da = +m[2];
      if (!mo || da < 1 || da > 31) return false;
      let y = +today.slice(0, 4);
      let iso = `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
      if (iso < today) { y += 1; iso = `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`; }
      const dt = new Date(iso + 'T12:00:00Z');
      if (dt.getUTCMonth() + 1 !== mo || dt.getUTCDate() !== da) return false;
      range = [iso, iso]; dateLabel = fmt(iso); dateShort = fmtShort(iso); return true;
    });
    if (!range) strip(/\b(on|this|next)\s+(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)\b/i, 'date', m => {
      const mod = m[1].toLowerCase(), target = DAYS[m[2].toLowerCase()];
      let diff = (target - dow(today) + 7) % 7;
      if (mod === 'next' && diff === 0) diff = 7;
      const iso = addDays(today, diff);
      range = [iso, iso]; dateLabel = fmt(iso); dateShort = fmtShort(iso); return true;
    });

    if (!strip(/\b(?:free|no\s+cover)\b/i, 'price', () => { price = 'free'; return true; })) {
      strip(/\b(?:under\s*\$?\s*20|cheap)\b/i, 'price', () => { price = 'under20'; return true; });
    }
    if (!strip(/\ball[\s-]?ages\b/i, 'age', () => { age = 'all-ages'; return true; })) {
      if (!strip(/\b21\s*\+/i, 'age', () => { age = '21+'; return true; })) {
        strip(/\b18\s*\+/i, 'age', () => { age = '18+'; return true; });
      }
    }
    for (const tw of knownTowns) {
      if (strip(new RegExp('\\b' + escRe(tw) + '\\b', 'i'), 'town', () => { town = tw; return true; })) break;
    }
    for (const cp of catPatterns) {
      if ((!presentCats || presentCats.includes(cp.cat)) && strip(cp.re, 'cat', () => { cat = cp.cat; return true; })) break;
    }
    for (const em of extraMatchers) {
      if (extra[em.key]) continue;
      strip(em.re, em.key, () => { extra[em.key] = em.val; return true; });
    }
    if (!range) {
      strip(/^\s*weekend\s*$/i, 'date', () => {
        const r = shortcutRange(today, 'weekend'); range = r.range; dateLabel = r.label; dateShort = r.short; whenKey = 'weekend'; return true;
      });
    }
    if (!range) {
      strip(/^\s*(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)\s*$/i, 'date', m => {
        const target = DAYS[m[1].toLowerCase()];
        const diff = (target - dow(today) + 7) % 7;
        const iso = addDays(today, diff);
        range = [iso, iso]; dateLabel = fmt(iso); dateShort = fmtShort(iso); return true;
      });
    }
    return { range, dateLabel, dateShort, whenKey, town, price, age, cat, extra, remainder: text, matched };
  }

  // ---- shared popover / focus-trapped drawer / keyboard chrome ----
  const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  function bindChrome(cfg) {
    const popPairs = cfg.popPairs || [];
    const moreBtn = cfg.moreBtn, drawerEl = cfg.drawerEl, backdropEl = cfg.backdropEl, drawerCloseBtn = cfg.drawerCloseBtn, qEl = cfg.qEl;
    let activePopBtn = null;

    function closePopovers(restoreFocus) {
      const prev = activePopBtn;
      activePopBtn = null;
      popPairs.forEach(({ btn, pop }) => {
        if (pop) pop.hidden = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
      });
      if (restoreFocus && prev) prev.focus();
    }
    function openPopover(targetBtn, targetPop) {
      const wasOpen = !targetPop.hidden;
      closePopovers(false);
      if (!wasOpen) {
        targetPop.hidden = false;
        targetBtn.setAttribute('aria-expanded', 'true');
        activePopBtn = targetBtn;
      }
    }
    function setDrawer(open) {
      if (!drawerEl || !backdropEl) return;
      if (open) closePopovers(false);
      drawerEl.hidden = !open;
      backdropEl.hidden = !open;
      if (moreBtn) moreBtn.setAttribute('aria-expanded', String(open));
      if (open && drawerCloseBtn) drawerCloseBtn.focus();
      else if (!open && moreBtn) moreBtn.focus();
    }

    popPairs.forEach(({ btn, pop }) => {
      if (btn && pop) btn.addEventListener('click', ev => { ev.stopPropagation(); openPopover(btn, pop); });
    });
    document.addEventListener('click', ev => {
      if (activePopBtn && !ev.target.closest('.fbar-item')) closePopovers(true);
    });
    if (moreBtn) moreBtn.addEventListener('click', () => setDrawer(drawerEl && drawerEl.hidden));
    if (drawerCloseBtn) drawerCloseBtn.addEventListener('click', () => setDrawer(false));
    if (backdropEl) backdropEl.addEventListener('click', () => setDrawer(false));
    if (drawerEl) {
      drawerEl.addEventListener('keydown', ev => {
        if (ev.key !== 'Tab' || drawerEl.hidden) return;
        const f = [...drawerEl.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (ev.shiftKey && (document.activeElement === first || document.activeElement === drawerEl)) {
          ev.preventDefault(); last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault(); first.focus();
        }
      });
    }
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') {
        if (drawerEl && !drawerEl.hidden) { setDrawer(false); return; }
        if (activePopBtn) { closePopovers(true); return; }
      }
      if (ev.key === '/' && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement && document.activeElement.tagName) || '')) {
        if (qEl) { ev.preventDefault(); qEl.focus(); qEl.select(); }
      }
    });
    return { closePopovers, openPopover, setDrawer };
  }

  function setGroupUI(container, attr, val) {
    if (!container) return;
    container.querySelectorAll(`button[data-${attr}]`).forEach(b => {
      const on = b.dataset[attr] === (val || '');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }
  function setSelectIfValid(el, val, ci) {
    if (!el) return;
    if (!val) { el.value = ''; return; }
    const low = val.toLowerCase();
    const match = [...el.options].find(o => ci ? o.value.toLowerCase() === low : o.value === val);
    el.value = match ? match.value : '';
  }
  function renderActiveTags(activeWrap, tags) {
    if (!activeWrap) return;
    activeWrap.hidden = !tags.length;
    if (!tags.length) { activeWrap.innerHTML = ''; return; }
    activeWrap.innerHTML =
      tags.map(p => `<button type="button" class="ftag" data-drop="${h(p.key)}" aria-label="Remove ${h(p.label)} filter">${h(p.label)} <span aria-hidden="true">✕</span></button>`).join('') +
      `<button type="button" class="ftag-clear" data-reset="1">Clear all</button>`;
  }

  function safeLinks(lists) {
  (lists || []).forEach(a => a && a.forEach(x => ['link', 'affiliate'].forEach(k => { if (x[k] && !/^https?:\/\//i.test(String(x[k]))) x[k] = '#'; })));
  }

  // ---- first-paint helpers: don't block the first list on later cards, indexing, or JSON-LD ----
  function whenIdle(fn, timeout) {
    if (typeof requestIdleCallback === 'function') return { kind: 'ric', id: requestIdleCallback(fn, { timeout: timeout || 400 }) };
    return { kind: 't', id: setTimeout(fn, 16) };
  }
  function cancelIdle(handle) {
    if (!handle) return;
    if (handle.kind === 'ric' && typeof cancelIdleCallback === 'function') cancelIdleCallback(handle.id);
    else clearTimeout(handle.id);
  }
  function cancelFill(el) {
    if (!el) return;
    if (el._grIO) { el._grIO.disconnect(); el._grIO = null; }
    if (el._grFill) { cancelIdle(el._grFill); el._grFill = null; }
  }
  function cutAtDay(items, dateOf, minCount) {
    const n = items.length;
    if (minCount >= n) return n;
    if (minCount <= 0) return 0;
    const d = dateOf(items[minCount - 1]);
    let i = minCount;
    while (i < n && dateOf(items[i]) === d) i++;
    return i;
  }
  function fillAgenda(agenda, items, dateOf, renderItem, today, opts) {
    opts = opts || {};
    cancelFill(agenda);
    if (!agenda) return;
    if (!items.length) {
      agenda.style.minHeight = '';
      agenda.innerHTML = opts.emptyHTML || '';
      return;
    }
    const hash = String(opts.hash || '').replace(/^#/, '');
    const idOf = opts.idOf;
    const hashIdx = (hash && idOf) ? items.findIndex(it => idOf(it) === hash) : -1;
    const minFirst = opts.initial || 30;
    let firstEnd = items.length;
    if (hashIdx < 0 && items.length > minFirst) firstEnd = cutAtDay(items, dateOf, minFirst);
    agenda.innerHTML = (window.GRPane ? GRPane.groupDays(items.slice(0, firstEnd), dateOf, renderItem, today) : '');
    if (firstEnd >= items.length) {
      agenda.style.minHeight = '';
      return;
    }
    const per = agenda.offsetHeight / Math.max(1, firstEnd);
    let i = firstEnd;
    const chunk = opts.chunk || 40;
    const sent = document.createElement('div');
    sent.setAttribute('data-agenda-more', '1');
    sent.setAttribute('aria-hidden', 'true');
    sent.style.minHeight = Math.round(per * (items.length - firstEnd)) + 'px';
    agenda.appendChild(sent);
    agenda.style.minHeight = '';
    function pump() {
      if (!agenda._grFill && i > firstEnd) return;
      const end = cutAtDay(items, dateOf, i + chunk);
      sent.insertAdjacentHTML('beforebegin', GRPane.groupDays(items.slice(i, end), dateOf, renderItem, today));
      i = end;
      if (i < items.length) {
        sent.style.minHeight = Math.round(per * (items.length - i)) + 'px';
        agenda._grFill = whenIdle(pump, 200);
      } else {
        agenda._grFill = null;
        sent.remove();
        if (opts.onDone) opts.onDone();
      }
    }
    function startRest() {
      if (agenda._grIO) { agenda._grIO.disconnect(); agenda._grIO = null; }
      if (i >= items.length || agenda._grFill) return;
      agenda._grFill = whenIdle(pump, 200);
    }
    if (typeof IntersectionObserver === 'function') {
      const io = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting)) startRest();
      }, { root: null, rootMargin: '800px 0px' });
      io.observe(sent);
      agenda._grIO = io;
    } else {
      agenda._grFill = whenIdle(pump, 800);
    }
  }
  function loadAfterPaint(file, onload) {
    const name = String(file || '').split('?')[0].split('/').pop();
    if (!name) return;
    if ([...document.scripts].some(s => (s.src || '').includes(name))) { if (onload) onload(); return; }
    const hook = [...document.scripts].find(s => /\.js(\?|$)/.test(s.src || ''));
    const m = hook && /\?v=([^&]+)/.exec(hook.src);
    const stamp = m ? ('?v=' + m[1]) : '';
    const run = () => {
      if ([...document.scripts].some(s => (s.src || '').includes(name))) { if (onload) onload(); return; }
      const s = document.createElement('script');
      s.src = name + stamp;
      if (onload) s.onload = onload;
      document.body.appendChild(s);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(run, 0));
    else setTimeout(run, 0);
  }
  function injectJsonLd(builder) {
    whenIdle(() => {
      const ld = typeof builder === 'function' ? builder() : builder;
      if (!ld || (Array.isArray(ld) && !ld.length)) return;
      const s = document.createElement('script');
      s.type = 'application/ld+json';
      s.textContent = JSON.stringify(ld);
      document.head.appendChild(s);
    }, 2000);
  }
  function warmInIdle(items, indexFn) {
    let i = 0;
    function run(deadline) {
      const cap = (deadline && typeof deadline.timeRemaining === 'function') ? Math.max(4, deadline.timeRemaining()) : 8;
      const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      while (i < items.length) {
        indexFn(items[i++]);
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (now - t0 > cap) break;
      }
      if (i < items.length) whenIdle(run, 400);
    }
    whenIdle(run, 800);
  }

  const api = {
    safeLinks, whenIdle, cancelFill, fillAgenda, injectJsonLd, warmInIdle, loadAfterPaint,
    h, escRe, norm, STOPWORDS, tokens, removePhrase,
    addDays, daysBetween, dow, fmt, fmtShort, shortcutRange,
    TOWN_UNKNOWN, townOf, priceInfo, priceMatch, ageInfo,
    editDist, maxErr, fuzzyWordIn, scoreItem, bestDidYouMean, nearestDates,
    parseQuery, bindChrome, setGroupUI, setSelectIfValid, renderActiveTags
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GRSearch = api;
})(this);
