// GRH split-pane + glanceable micro-facts (Bill-approved Mockup v1 + 3 tweaks, 2026-12-12).
// Wide screens (>= 700px): list on the left, sticky Detail Preview Pane on the right.
//   - First visible listing is selected on load and after filters change (pane never blank).
//   - Clicking a row selects and locks it; hovering other rows never switches (no hover preview).
//   - Up/Down arrow keys and Prev/Next step through the visible list.
// Phones (< 700px): tapping anywhere on a card opens the bottom sheet; the card's Tickets link goes straight through.
// Nearby parking + dinner/drinks come from places-gr.json (OpenStreetMap) and VENUE_GEO (venue-geo.js); a venue with
// no coordinates gets no nearby block. Nothing here invents facts: every value comes from the page data.
(function (root) {
  'use strict';

  // ---------- pure helpers (unit-tested in scripts/test-grh-split.js) ----------
  function clean(raw) {
    var t = String(raw == null ? '' : raw).trim().toLowerCase()
      .replace(/&/g, ' and ').replace(/['\u2018\u2019.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    if (t.indexOf('the ') === 0 && t.length > 4) t = t.slice(4).trim();
    return t;
  }
  // Candidate keys for a venue text: whole text, text before "(", text inside "(...)", both sides of " at ",
  // and the first comma segment of its venues.js address (e.g. "The Intersection, 133 ...").
  function venueKeys(venue, address) {
    var v = String(venue || '');
    var out = [v];
    var paren = /\(([^)]*)\)/.exec(v);
    if (paren) { out.push(v.slice(0, paren.index)); out.push(paren[1].replace(/^at\s+/i, '')); }
    v.split(/\s+at\s+/i).forEach(function (p) { out.push(p); });
    if (address && /,/.test(address) && !/^\d/.test(address)) out.push(address.split(',')[0]);
    var seen = {};
    return out.map(clean).filter(function (k) { if (!k || seen[k]) return false; seen[k] = 1; return true; });
  }
  function matchVenue(geo, venue, address) {
    if (!geo || !venue) return null;
    var keys = venueKeys(venue, address);
    for (var i = 0; i < keys.length; i++) {
      for (var j = 0; j < geo.length; j++) {
        var g = geo[j];
        if (clean(g.k) === keys[i] || (g.a || []).some(function (a) { return clean(a) === keys[i]; })) return g;
      }
    }
    return null;
  }
  function haversine(lat1, lon1, lat2, lon2) {
    var R = 6371000, rad = Math.PI / 180;
    var dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  var PARK_MAX_M = 1200, EAT_MAX_M = 1200;
  // Nearest PARKING (1) and nearest DINNER/DRINKS (up to 3, sit-down kinds first: fast food is skipped).
  function nearby(places, pt) {
    if (!places || !pt) return { parking: [], food: [] };
    var withD = [];
    places.forEach(function (p) {
      if (typeof p.lat !== 'number' || typeof p.lon !== 'number' || !p.name) return;
      withD.push({ p: p, d: haversine(pt.lat, pt.lon, p.lat, p.lon) });
    });
    withD.sort(function (a, b) { return a.d - b.d; });
    var parking = withD.filter(function (x) { return x.p.kind === 'PARKING' && x.d <= PARK_MAX_M; }).slice(0, 1);
    var food = withD.filter(function (x) { return (x.p.kind === 'DINNER' || x.p.kind === 'DRINKS') && x.p.amenity !== 'fast_food' && x.d <= EAT_MAX_M; }).slice(0, 3);
    return { parking: parking, food: food };
  }
  function distLabel(m) {
    var mi = m / 1609.344;
    if (mi < 0.1) return Math.max(50, Math.round(m * 3.28084 / 50) * 50) + ' ft';
    return mi.toFixed(1) + ' mi';
  }
  // "Free" only when the listing title itself says so (titles come from the venue's own listing).
  function isFree(item) {
    return /^\s*free\b/i.test(item.title || '') || /\bfree (admission|entry|show|concert|event)\b/i.test(item.title || '');
  }
  function shortMD(ymd) {
    var p = String(ymd || '').split('-').map(Number);
    if (p.length !== 3 || !p[0]) return '';
    return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p[1] - 1] + ' ' + p[2];
  }
  function category(item) {
    if (item.kind === 'note' || item.kind === 'sport') return item.sport || (item.tags || [])[0] || '';
    if (item.kind === 'seasonal') return item.type || (item.tags || [])[0] || '';
    return item.genre || (item.tags || [])[0] || '';
  }
  // Glanceable chips on the list rows (never the venue; never invented).
  function rowFacts(item) {
    var out = [];
    if (isFree(item)) out.push({ cls: 'free', text: 'Free' });
    if (item.kind === 'seasonal' && !item.isConcert && item.endDate && item.endDate > item.date) out.push({ cls: 'run', text: 'Through ' + shortMD(item.endDate) });
    return out;
  }
  // Quick facts in the pane: no venue (it has its own section), no date line (shown under the title).
  function quickFacts(item) {
    var out = [];
    var end = item.end || (item.endDate && item.endDate > item.date ? item.endDate : '');
    if (end && end > item.date) out.push(['Run', 'Through ' + shortMD(end)]);
    if (isFree(item)) out.push(['Price', 'Free']);
    if (item.kind === 'seasonal' && item.season) out.push(['Season', item.season]);
    if (item.kind === 'note') out.push(['Season', 'Off-season']);
    var v = clean(item.venue);
    (item.facts || []).forEach(function (f) {
      if (/date|time|when|venue|location|season/i.test(f[0])) return;
      if (v && clean(f[1]) === v) return;
      out.push(f);
    });
    return out;
  }
  function whenText(item, whenLine) {
    if (item.kind === 'note') return 'Off-season';
    if (item.kind === 'seasonal' && !item.isConcert) return item.when || '';
    return whenLine ? whenLine(item.date, item.time, item.end || '') : (item.date + ' ' + (item.time || ''));
  }

  var API = { clean: clean, venueKeys: venueKeys, matchVenue: matchVenue, haversine: haversine, nearby: nearby, distLabel: distLabel, isFree: isFree, rowFacts: rowFacts, quickFacts: quickFacts, category: category, shortMD: shortMD };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }
  root.GRHSplit = API;

  // ---------- page wiring ----------
  var D = root.GRH_DATA, U = root.GRH_UI;
  if (!D || !U || typeof document === 'undefined') return;
  var view = document.querySelector('.view');
  var ledger = document.getElementById('listings');
  if (!view || !ledger) return;
  var esc = D.h;
  var GEO = typeof VENUE_GEO !== 'undefined' ? VENUE_GEO : [];
  var VEN = typeof VENUES !== 'undefined' ? VENUES : {};
  var noun1 = D.noun1 || 'show';
  var mq = root.matchMedia ? root.matchMedia('(min-width: 700px)') : { matches: true, addEventListener: function () {} };
  // ?layout=list keeps the classic one-column list (inline Details, row action pills) on any screen.
  var CLASSIC = /(?:^|[?&])layout=list(?:&|$)/.test(location.search.slice(1));
  if (CLASSIC) return;

  // Layout: <div class="split"><ledger/><aside class="sp-pane"/></div>
  var split = document.createElement('div');
  split.className = 'split';
  ledger.parentNode.insertBefore(split, ledger);
  split.appendChild(ledger);
  var pane = document.createElement('aside');
  pane.className = 'sp-pane';
  pane.setAttribute('aria-label', 'Selected ' + noun1 + ' details');
  pane.innerHTML =
    '<div class="sp-top"><p class="sp-hint"><kbd aria-hidden="true">\u2191</kbd><kbd aria-hidden="true">\u2193</kbd> <span>Browse ' + esc(D.noun || 'shows') + '</span></p>' +
    '<p class="sp-pos" aria-live="polite"></p>' +
    '<div class="sp-nav"><button type="button" class="sp-iconbtn" data-sp-step="-1" aria-label="Previous ' + esc(noun1) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
    '<button type="button" class="sp-iconbtn" data-sp-step="1" aria-label="Next ' + esc(noun1) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></div>' +
    '<div class="sp-body" tabindex="-1"></div><div class="sp-actions"></div>';
  split.appendChild(pane);
  var paneBody = pane.querySelector('.sp-body');
  var paneActs = pane.querySelector('.sp-actions');
  var posEl = pane.querySelector('.sp-pos');

  var S = { id: '', locked: false };
  function wide() { return mq.matches; }
  function syncMode() { document.body.classList.toggle('has-split', wide()); }
  syncMode();
  if (mq.addEventListener) mq.addEventListener('change', function () { syncMode(); ensureSelection(); });

  function visibleRows() {
    return Array.prototype.slice.call(ledger.querySelectorAll('.week-panel:not([hidden]) .show-item')).filter(function (r) { return r.offsetParent !== null || !wide(); });
  }

  // ---------- nearby (places-gr.json) ----------
  var placesP = null;
  function loadPlaces() {
    if (placesP) return placesP;
    var get = function (u) { return fetch(u, { credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); };
    placesP = get('places-gr.json').catch(function () { return get('https://grhappenings.com/places-gr.json'); })
      .then(function (j) { return (j && j.places) || []; })
      .catch(function () { return null; });
    return placesP;
  }
  function placeLine(x, label) {
    var p = x.p;
    var bits = [p.address, distLabel(x.d) + ' away'].filter(Boolean).map(esc).join(' \u00b7 ');
    return '<li><a class="sp-place" href="' + esc(U.mapGoogle(p.name + (p.address ? ', ' + p.address : ''))) + '" target="_blank" rel="noopener" aria-label="' + esc(label + ': ' + p.name + ', ' + distLabel(x.d) + ' away (Google Maps)') + '">' +
      '<span class="sp-place-k">' + esc(label) + '</span><span class="sp-place-n">' + esc(p.name) + '</span><span class="sp-place-m">' + bits + '</span></a></li>';
  }
  function fillNearby(box, item) {
    var g = matchVenue(GEO, item.venue, VEN[item.venue]);
    if (!g) { box.remove(); return; }
    loadPlaces().then(function (places) {
      if (!box.isConnected) return;
      var n = nearby(places, g);
      if (!places || (!n.parking.length && !n.food.length)) { box.remove(); return; }
      var html = '<ul class="sp-near-list">';
      n.parking.forEach(function (x) { html += placeLine(x, 'Parking'); });
      n.food.forEach(function (x) { html += placeLine(x, x.p.kind === 'DRINKS' ? 'Drinks' : 'Dinner'); });
      html += '</ul><p class="sp-osm">Nearby places \u00a9 <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors</p>';
      box.innerHTML = '<h4 class="sp-near-h">Parking &amp; nearby dinner/drinks</h4>' + html;
      box.dataset.ready = '1';
    });
  }

  // ---------- pane content ----------
  function parts(item, sfx) {
    var a = esc(item.aname || item.title);
    var id = esc(item.id);
    var tid = 'sp-title' + sfx;
    var cat = category(item);
    var body = (cat ? '<p class="sp-cat">' + esc(cat) + '</p>' : '') +
      '<h2 class="sp-title" id="' + tid + '">' + esc(item.title) + '</h2>' +
      '<p class="sp-when">' + esc(whenText(item, D.whenLine)) + '</p>';
    var qf = quickFacts(item);
    if (qf.length) body += '<ul class="sp-qf">' + qf.map(function (f) { return '<li><span class="k">' + esc(f[0]) + '</span><span class="val">' + esc(f[1]) + '</span></li>'; }).join('') + '</ul>';
    if (item.summary) body += '<p class="sp-hook">' + esc(item.summary) + '</p>';
    if (item.noteText) body += '<p class="sp-hook">' + esc(item.noteText) + '</p>';
    (item.bios || []).forEach(function (b) {
      var src = D.safeSource(b.source), host = '';
      try { host = src ? new URL(src).hostname.replace(/^www\./, '') : ''; } catch (e) { host = ''; }
      body += '<section class="sp-sec"><h3>' + esc(b.title || 'Who is this?') + '</h3><p>' + esc(b.text) + '</p>' +
        (src && host ? '<p class="sp-src">Source: <a href="' + esc(src) + '" target="_blank" rel="noopener" aria-label="Source: ' + esc(host) + ' for ' + a + '">' + esc(host) + '</a></p>' : '') + '</section>';
    });
    if (item.venue) {
      var addr = VEN[item.venue] || '';
      body += '<section class="sp-sec"><h3>' + (item.kind === 'seasonal' ? 'Location' : 'Venue') + ' &amp; parking</h3>' +
        '<p class="sp-venue">' + esc(item.venue) + '</p>' + (addr ? '<p class="sp-addr">' + esc(addr) + '</p>' : '') +
        '<div class="sp-maps"><a class="sp-btn" href="' + esc(U.mapGoogle(item.venue)) + '" target="_blank" rel="noopener" aria-label="Map (Google): ' + esc(item.venue) + '">Map (Google)</a>' +
        '<a class="sp-btn" href="' + esc(U.mapApple(item.venue)) + '" target="_blank" rel="noopener" aria-label="Map (Apple): ' + esc(item.venue) + '">Map (Apple)</a></div>' +
        '<div class="sp-near" data-near-for="' + id + '"></div></section>';
    }
    var cur = U.markState(item.id);
    var acts = '';
    if (item.ticket && item.ticket.ok) {
      acts += '<a class="sp-tickets" href="' + esc(item.ticket.href) + '" target="_blank" rel="' + (item.ticket.affiliate ? 'noopener sponsored' : 'noopener') + '" data-title="' + a + '" aria-label="' + esc(item.ticketLabel || 'Tickets') + ' for ' + a + '">' + esc(item.ticketLabel || 'Tickets') + '</a>';
    }
    var row = '';
    if (item.kind !== 'note') {
      ['going', 'interested'].forEach(function (k) {
        var on = cur === k;
        row += '<button type="button" class="sp-act b ' + k + (on ? ' on' : '') + '" data-pick="' + k + '" data-show="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-pressed="' + on + '" aria-label="' + esc(pickLabel(k, on)) + ': ' + a + '">' + esc(pickLabel(k, on)) + '</button>';
      });
    }
    row += '<button type="button" class="sp-act b share" data-share="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-label="Share ' + a + '">Share</button>';
    if (item.kind !== 'note') {
      var calId = 'sp-cal' + sfx + '-' + item.id;
      row += '<span class="qa-group sp-calgrp"><button type="button" class="sp-act qa-trigger" data-qa-trigger="cal" aria-expanded="false" aria-controls="' + esc(calId) + '" aria-label="Calendar: choose Apple or Google for ' + a + '">Calendar</button>' +
        '<div class="qa-pop sp-pop" id="' + esc(calId) + '" role="group" aria-label="Add to calendar" data-lazy-pop="cal" data-item-id="' + id + '" hidden></div></span>';
    }
    acts += '<div class="sp-row">' + row + '</div>' + (D.ftcHTML ? D.ftcHTML(item.ticket, 'sp-ftc') : '');
    return { body: body, acts: acts };
  }

  function pickLabel(k, on) { return (k === 'going' ? 'Going' : 'Interested') + (on ? ' \u2713' : ''); }
  // grh-ui.js relabels pick buttons with its long form after a tap; keep the pane's short labels (no clipping).
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.sp-act[data-pick]')) return;
    setTimeout(function () {
      document.querySelectorAll('.sp-act[data-pick]').forEach(function (btn) {
        var on = btn.getAttribute('aria-pressed') === 'true';
        btn.textContent = pickLabel(btn.dataset.pick, on);
        btn.setAttribute('aria-label', pickLabel(btn.dataset.pick, on) + ': ' + (btn.dataset.title || ''));
      });
    }, 0);
  });
  function renderPane(item) {
    var p = parts(item, '');
    paneBody.innerHTML = p.body;
    paneActs.innerHTML = p.acts;
    paneBody.scrollTop = 0;
    var near = paneBody.querySelector('.sp-near');
    if (near) fillNearby(near, item);
  }

  function select(id, opts) {
    opts = opts || {};
    var item = D.itemsById[id];
    if (!item) return;
    S.id = id;
    if (opts.lock) S.locked = true;
    ledger.querySelectorAll('.show-item.sp-sel').forEach(function (r) { r.classList.remove('sp-sel'); r.removeAttribute('aria-current'); });
    var rows = visibleRows();
    var row = null;
    rows.forEach(function (r) { if (r.dataset.id === id && !row) row = r; });
    if (row) { row.classList.add('sp-sel'); row.setAttribute('aria-current', 'true'); }
    pane.dataset.selected = id;
    renderPane(item);
    var i = row ? rows.indexOf(row) : -1;
    posEl.textContent = i >= 0 ? (i + 1) + ' of ' + rows.length : '';
    if (row && opts.scroll) {
      var r = row.getBoundingClientRect();
      if (r.top < 90 || r.bottom > root.innerHeight - 10) row.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    }
  }
  function ensureSelection() {
    if (!wide()) return;
    var rows = visibleRows();
    pane.hidden = !rows.length;
    if (!rows.length) return;
    var still = rows.some(function (r) { return r.dataset.id === S.id; });
    if (!still) { S.locked = false; select(rows[0].dataset.id); }
    else select(S.id);
  }
  function step(dir) {
    var rows = visibleRows();
    if (!rows.length) return;
    var i = -1;
    rows.forEach(function (r, k) { if (r.dataset.id === S.id && i < 0) i = k; });
    var n = Math.max(0, Math.min(rows.length - 1, i + dir));
    select(rows[n].dataset.id, { lock: true, scroll: true });
  }

  U.onUpdate(function () { setTimeout(ensureSelection, 0); });
  // "Show more" adds rows without update(); keep the position label honest.
  new MutationObserver(function () { if (wide() && S.id) { var rows = visibleRows(); var i = -1; rows.forEach(function (r, k) { if (r.dataset.id === S.id && i < 0) i = k; }); posEl.textContent = i >= 0 ? (i + 1) + ' of ' + rows.length : ''; if (!ledger.querySelector('.show-item.sp-sel')) ensureSelection(); } })
    .observe(ledger, { childList: true, subtree: true });

  function interactive(t) { return t.closest('a[href], input, select, textarea, label, summary, .qa-group, button:not(.show-title-btn):not(.qa-details)'); }

  // Capture phase: in split mode and on phones, the title and "Details" buttons select / open the sheet instead of the inline liner.
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest) return;
    var step1 = t.closest('[data-sp-step]');
    if (step1) { step(+step1.dataset.spStep); return; }
    var card = t.closest('.show-item');
    if (!card || !ledger.contains(card)) return;
    var hit = interactive(t);
    if (hit) return;
    var viaBtn = t.closest('.show-title-btn, .qa-details');
    if (wide()) {
      if (viaBtn) { e.preventDefault(); e.stopPropagation(); }
      select(card.dataset.id, { lock: true });
      return;
    }
    // Phone: whole-card tap opens the sheet (focus returns to the Details pill when that was the trigger).
    if (viaBtn) { e.preventDefault(); e.stopPropagation(); }
    openSheetFor(card, viaBtn && viaBtn.classList.contains('qa-details') ? viaBtn : null);
  }, true);

  // Phone card Tickets link: goes straight to tickets, never opens the sheet.
  ledger.addEventListener('click', function (e) {
    var tk = e.target.closest && e.target.closest('.show-actions a.btn-primary');
    if (tk) tk.dataset.spBypass = '1';
  });

  document.addEventListener('keydown', function (e) {
    if (!wide() || U.sheetOpen() || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var a = document.activeElement;
    if (a && a.closest && (a.closest('input, textarea, select, [contenteditable="true"], .qa-row, .qa-group, .chip-strip-wrap, .cs-block, .time-tabs, .phone-swipe, .dates-pop, details[open]') )) return;
    e.preventDefault();
    step(e.key === 'ArrowDown' ? 1 : -1);
  });

  // ---------- phone bottom sheet ----------
  function openSheetFor(card, trigger) {
    var item = D.itemsById[card.dataset.id];
    if (!item) return;
    var p = parts(item, '-sheet');
    var trig = trigger || card.querySelector('.show-title-btn') || card;
    var wrap = U.openSheetHTML(trig, '<div class="sp-sheet">' + p.body + '</div>', '<div class="sp-actions sp-actions-sheet">' + p.acts + '</div>');
    wrap.classList.add('sp-sheet-wrap');
    var near = wrap.querySelector('.sp-near');
    if (near) fillNearby(near, item);
    wireSwipe(wrap);
  }
  function wireSwipe(wrap) {
    if (wrap.dataset.spSwipe) return;
    wrap.dataset.spSwipe = '1';
    var panel = wrap.querySelector('.dsheet-panel'), body = wrap.querySelector('.dsheet-body');
    var y0 = null, dy = 0;
    panel.addEventListener('touchstart', function (e) {
      var fromHandle = e.target.closest('.dsheet-handle, .dsheet-head, .sp-cat') || (body.scrollTop <= 0 && e.target.closest('.dsheet-body'));
      y0 = fromHandle ? e.touches[0].clientY : null; dy = 0;
    }, { passive: true });
    panel.addEventListener('touchmove', function (e) {
      if (y0 == null) return;
      dy = Math.max(0, e.touches[0].clientY - y0);
      if (dy > 0) panel.style.transform = 'translateY(' + dy + 'px)';
    }, { passive: true });
    panel.addEventListener('touchend', function () {
      if (y0 == null) return;
      panel.style.transform = '';
      if (dy > 80) U.closeSheet();
      y0 = null; dy = 0;
    });
  }

  // Sticky offset below a sticky masthead, if any.
  function setTop() {
    var m = document.querySelector('.masthead');
    var top = 12;
    if (m && getComputedStyle(m).position === 'sticky') top += m.getBoundingClientRect().height;
    pane.style.setProperty('--sp-top', top + 'px');
  }
  setTop();
  root.addEventListener('resize', setTop);
  ensureSelection();
  root.GRHSplit.state = S;
  root.GRHSplit.select = select;
})(typeof window !== 'undefined' ? window : this);
