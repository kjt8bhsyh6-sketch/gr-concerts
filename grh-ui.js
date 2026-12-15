// GRH redesign v1.3 — interactive controller for index.html, sports.html, seasonal.html.
// Adapts mockup-ui.js to single-page runtime DOM with lazy liner/menu from GRH_DATA,
// Marks (localStorage), GRICS (Apple/Google Calendar), GRMAP (venues.js), profiles.js & refresh.js.
(function () {
  'use strict';

  var D = window.GRH_DATA;
  if (!D) return;

  var page = D.page;
  var esc = D.h;
  var TODAY = D.today;

  // Escape a value for use inside a quoted CSS attribute selector (hash links and ids come from the URL).
  function cssEsc(v) {
    var s = String(v == null ? '' : v);
    if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(s);
    return s.replace(/[^a-zA-Z0-9_\u00a0-\uffff-]/g, '\\$&');
  }

  // ---- Toast ----
  var toastTimer = null;
  var toastEl = document.getElementById('toast');
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2400);
  }

  // ---- Search normalization (matches app.js: accents, apostrophes, St. = Saint, stopwords) ----
  function norm(str) {
    return String(str || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/['’`´]s\b/g, '')
      .replace(/['’`´.]/g, '')
      .replace(/\bsaint\b/g, 'st')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  var STOPWORDS = /^(a|an|the|at|in|on|of|for|to|tonight|today)$/;
  function queryTokens(raw) {
  var q = norm(raw);
    if (!q) return [];
    var parts = q.split(' ').filter(Boolean);
    var filtered = parts.filter(function (w) { return !STOPWORDS.test(w); });
    return filtered.length ? filtered : parts;
  }

  // ---- Pure filter / count / date-window logic (no DOM; exported for tests as window.GRH_LOGIC) ----
  // f = { key: 'venue'|'team'|'type'|'', val, genre, onlyNew, mine }
  function rowMatchesBase(it, f, toks) {
    if (toks.length) {
      var blob = it._ns || (it._ns = norm(it.search));
      for (var i = 0; i < toks.length; i++) if (blob.indexOf(toks[i]) === -1) return false;
    }
    if (f.key && f.val && it[f.key] !== f.val) return false;
    if (f.genre) {
      var eg = it.genre || '';
      var g = f.genre;
      if (eg !== g && !((g === 'Classical' || g === 'Orchestral') && (eg === 'Classical' || eg === 'Orchestral'))) return false;
    }
    if (f.onlyNew && !it.isNew) return false;
    if (f.mine) {
      if (!(window.Marks && Marks.match(it.id, f.mine))) return false;
    }
    return true;
  }
  function rowInRange(it, rg) {
    if (!rg) return true;
    if (it.kind === 'note') return false; // off-season notes have no date
    var start = it.date ? (it.kind === 'seasonal' ? it.sort : it.date) : '';
    if (!start) return false;
    var end = it.endDate || start;
    return start <= rg.to && end >= rg.from;
  }
  function tally(rows, f, toks, rg) {
    var counts = { this: 0, next: 0, later: 0 };
    var rangeTotal = 0;
    rows.forEach(function (it) {
      var okBase = rowMatchesBase(it, f, toks);
      if (!okBase) return;
      if (page === 'seasonal') {
        (it.weeks || []).forEach(function (w) { if (w in counts) counts[w]++; });
      } else if (it.wk in counts) {
        counts[it.wk]++;
      }
      if (rowInRange(it, rg)) rangeTotal++;
    });
    return { counts: counts, rangeTotal: rangeTotal };
  }
  function panelList(rows, key, f, toks, rg) {
    return rows.filter(function (it) {
      if (!rowMatchesBase(it, f, toks) || !rowInRange(it, rg)) return false;
      if (page === 'seasonal') return key === 'all' || (it.weeks || []).indexOf(key) !== -1;
      return it.wk === key;
    });
  }
  function scrollEdges(scrollLeft, clientWidth, scrollWidth) {
    var x = Number(scrollLeft) || 0;
    var cw = Number(clientWidth) || 0;
    var sw = Number(scrollWidth) || 0;
    var max = sw - cw;
    var overflow = max > 2;
    if (!overflow) return { overflow: false, atStart: true, atEnd: true };
    return { overflow: true, atStart: x <= 2, atEnd: x >= max - 2 };
  }
  function scrollStep(clientWidth, dir) {
    var cw = Number(clientWidth) || 0;
    var d = Number(dir) || 0;
    if (cw <= 0 || !d) return 0;
    var sign = d < 0 ? -1 : 1;
    var px = sign * Math.round(cw * 0.7);
    return px === 0 ? 0 : px;
  }
  function chooserKeyAction(key, isOpen, onTrigger) {
    if (key === 'Escape' && isOpen) return 'close-focus-trigger';
    if (key === 'ArrowDown' && onTrigger) return 'open-first';
    if (key === 'ArrowDown' && !onTrigger && isOpen) return 'next';
    if (key === 'ArrowUp' && !onTrigger && isOpen) return 'prev';
    return null;
  }
  var LOGIC = window.GRH_LOGIC = {
    norm: norm, queryTokens: queryTokens, rowMatchesBase: rowMatchesBase,
    rowInRange: rowInRange, tally: tally, panelList: panelList, cssEsc: cssEsc,
    scrollEdges: scrollEdges, scrollStep: scrollStep, chooserKeyAction: chooserKeyAction
  };

  var view = document.querySelector('.view');
  if (!view) return;

  function fmtShort(d) {
    var p = String(d).split('-').map(Number);
    var MON_S = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return MON_S[p[1] - 1] + ' ' + p[2];
  }

  // ---- Map links (uses venues.js GRMAP) ----
  function mapGoogle(place) {
    if (window.GRMAP && typeof GRMAP.google === 'function') return GRMAP.google(place);
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(String(place || '') + ', Grand Rapids, MI');
  }
  function mapApple(place) {
    if (window.GRMAP && typeof GRMAP.apple === 'function') return GRMAP.apple(place);
    return 'https://maps.apple.com/?q=' + encodeURIComponent(String(place || '') + ', Grand Rapids, MI');
  }

  // ---- Calendar helpers (GRICS for concerts/sports/seasonal concerts; all-day ICS/GCal for seasonal.js) ----
  var MARK_PREFIX = { going: '★ Going: ', interested: '♥ Interested: ' };
  function ymdCompact(s) { return String(s || '').replace(/-/g, ''); }
  function nextDayCompact(s) {
    var p = String(s).split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + 1)).toISOString().slice(0, 10).replace(/-/g, '');
  }
  function seasonalGCal(item, mark) {
    var title = (MARK_PREFIX[mark] || '') + item.title;
    var desc = item.type + '. ' + item.when + '. Info: ' + item.ticket.href + ' (confirm details with the organizer)';
    var q = new URLSearchParams({
      action: 'TEMPLATE',
      text: title,
      dates: ymdCompact(item.sort) + '/' + nextDayCompact(item.end || item.sort),
      ctz: 'America/Detroit',
      location: item.venue + ', Grand Rapids, MI',
      details: desc
    });
    return 'https://calendar.google.com/calendar/render?' + q.toString();
  }
  function seasonalIcs(item, mark) {
    var icsEsc = function (s) {
      return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    };
    var fold = function (l) {
      var o = [];
      while (l.length > 74) { o.push(l.slice(0, 74)); l = ' ' + l.slice(74); }
      o.push(l);
      return o.join('\r\n');
    };
    var title = (MARK_PREFIX[mark] || '') + item.title;
    var desc = item.type + '. ' + item.when + '. Info: ' + item.ticket.href + ' (confirm details with the organizer)';
    var st = mark === 'going'
      ? ['STATUS:CONFIRMED', 'TRANSP:OPAQUE']
      : mark === 'interested'
        ? ['STATUS:TENTATIVE', 'TRANSP:TRANSPARENT']
        : ['TRANSP:TRANSPARENT'];
    var lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GR Concerts//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'X-WR-CALNAME:' + icsEsc(item.title),
      'BEGIN:VEVENT',
      'UID:' + GRICS.slug(item.sort + '-' + item.title) + '@gr-seasonal',
      'DTSTAMP:' + ymdCompact(item.added || item.sort) + 'T120000Z',
      'DTSTART;VALUE=DATE:' + ymdCompact(item.sort),
      'DTEND;VALUE=DATE:' + nextDayCompact(item.end || item.sort),
      'SUMMARY:' + icsEsc(title)
    ].concat(st, [
      'LOCATION:' + icsEsc(item.venue + ', Grand Rapids, MI'),
      'DESCRIPTION:' + icsEsc(desc)
    ], item.ticket.href && item.ticket.href !== '#' ? ['URL:' + String(item.ticket.href).replace(/[\r\n]/g, '')] : [], [
      'END:VEVENT', 'END:VCALENDAR'
    ]);
    return lines.map(fold).join('\r\n') + '\r\n';
  }
  function googleCalHref(item, mark) {
    if (!item || item.kind === 'note') return '#';
    if (item.kind === 'seasonal' && !item.isConcert) return seasonalGCal(item, mark);
    return (window.GRICS && item.raw) ? GRICS.google(item.raw, mark) : '#';
  }
  function downloadIcs(item) {
    if (!item || item.kind === 'note' || !window.GRICS) return;
    var mark = window.Marks ? Marks.state(item.id) : '';
    var text = (item.kind === 'seasonal' && !item.isConcert)
      ? seasonalIcs(item, mark)
      : GRICS.calendar([item.raw], item.title, mark);
    var fname = (item.kind === 'seasonal' && !item.isConcert)
      ? item.id + '.ics'
      : GRICS.id(item.raw) + '.ics';
    var blob = new Blob([text], { type: 'text/calendar' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function sourceHost(u) {
    if (!u) return '';
    try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  // ---- Action-row pick icons: shapes live once per page in the inline <symbol> sprite (#grh-qa-...); buttons point to them with <use>. ----
  function qaIcon(name) {
    return '<svg class="qa-ico" aria-hidden="true"><use href="#grh-qa-' + name + '"/></svg>';
  }
  // Visible text of a Going / Interested button: a pressed one adds a check mark and a filled icon, so the state is not shown by colour alone (WCAG 1.4.1).
  function qaPickLabel(kind, on) {
    return (kind === 'going' ? 'Going' : 'Interested') + (on ? ' \u2713' : '');
  }
  function qaPickIcon(kind, on) {
    return qaIcon(kind === 'going' ? (on ? 'star-fill' : 'star') : (on ? 'heart-fill' : 'heart'));
  }
  var JA_SPARK_SVG = '<svg class="ja-spark" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 2.5l2.2 5.6 5.8.4-4.5 3.7 1.5 5.6L12 14.7l-5 3.1 1.5-5.6L4 8.5l5.8-.4z"/></svg>';

  // ---- Marks sync helper ----
  function markState(id) {
    return window.Marks ? Marks.state(id) : '';
  }
  function markLabel(kind, on) {
    return kind === 'going'
      ? (on ? '★ Going' : "☆ I'm going")
      : (on ? '♥ Interested' : '♡ Interested');
  }
  function restoreQaButton(btn, force) {
    if (!btn || !btn.classList || !btn.classList.contains('qa')) return;
    var kind = btn.dataset.pick;
    if (kind !== 'going' && kind !== 'interested') return;
    var on = markState(btn.dataset.id || btn.dataset.show) === kind;
    var label = qaPickLabel(kind, on);
    var iconName = kind === 'going' ? (on ? 'star-fill' : 'star') : (on ? 'heart-fill' : 'heart');
    var use = btn.querySelector('use');
    var lab = btn.querySelector('.qa-label');
    var stale = !use || use.getAttribute('href') !== '#grh-qa-' + iconName || !lab || lab.textContent !== label;
    if (force || stale) {
      btn.innerHTML = qaPickIcon(kind, on) + '<span class="qa-label">' + label + '</span>';
    }
    btn.setAttribute('aria-label', label + ': ' + (btn.dataset.title || ''));
  }
  function restoreQaLabels(scope) {
    var root = scope || view;
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('button.qa[data-pick]').forEach(function (btn) {
      restoreQaButton(btn, false);
    });
  }
  // Guard untouched marks.js: Marks.handle()/refresh() overwrites textContent of every button.going/interested[data-id]
  if (window.Marks && typeof Marks.handle === 'function' && !Marks._qaGuarded) {
    try {
      var origMarksHandle = Marks.handle;
      Marks.handle = function () {
        var res = origMarksHandle.apply(Marks, arguments);
        if (res) restoreQaLabels();
        return res;
      };
      Marks._qaGuarded = true;
    } catch (err) {}
  }
  function syncPickUI(id) {
    var cur = markState(id);
    document.querySelectorAll('button[data-pick][data-id="' + cssEsc(id) + '"]').forEach(function (btn) {
      var kind = btn.dataset.pick;
      var on = cur === kind;
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('on', on);
      if (btn.classList.contains('qa')) {
        restoreQaButton(btn, true);
      } else {
        btn.textContent = markLabel(kind, on);
        // the accessible name starts with the visible words (WCAG 2.5.3)
        btn.setAttribute('aria-label', markLabel(kind, on) + ': ' + (btn.dataset.title || ''));
      }
    });
    document.querySelectorAll('.show-item[data-id="' + cssEsc(id) + '"]').forEach(function (item) {
      item.classList.toggle('mark-going', cur === 'going');
      item.classList.toggle('mark-interested', cur === 'interested');
      var slot = item.querySelector('.pick-slot');
      if (!slot) return;
      slot.innerHTML = cur === 'going'
        ? '<span class="pick-badge pick-badge--going">★ Going</span>'
        : cur === 'interested'
          ? '<span class="pick-badge pick-badge--interested">♥ Interested</span>'
          : '';
    });
  }

  // ---- Lazy Action Choosers (Calendar / Map) + Playbill Liner Note ----
  function fillChooser(pop) {
    if (!pop || pop.dataset.filled) return;
    var item = D.itemsById[pop.dataset.itemId];
    if (!item) return;
    var kind = pop.dataset.lazyPop;
    var a = esc(item.aname);
    var id = esc(item.id);
    var cur = markState(item.id);
    var html = '';

    if (kind === 'cal' && item.kind !== 'note') {
      html =
        '<button type="button" class="qa-choice b ics" data-ics="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-label="Apple Calendar: ' + a + '">Apple Calendar</button>' +
        '<a class="qa-choice b gcal" data-gcal="' + id + '" data-id="' + id + '" data-title="' + a + '" href="' + esc(googleCalHref(item, cur)) + '" target="_blank" rel="noopener" aria-label="Google Calendar: ' + a + '">Google Calendar</a>';
    } else if (kind === 'map' && item.venue) {
      html =
        '<a class="qa-choice" href="' + esc(mapGoogle(item.venue)) + '" target="_blank" rel="noopener" aria-label="Google Maps: ' + esc(item.venue) + ' (' + a + ')">Google Maps</a>' +
        '<a class="qa-choice" href="' + esc(mapApple(item.venue)) + '" target="_blank" rel="noopener" aria-label="Apple Maps: ' + esc(item.venue) + ' (' + a + ')">Apple Maps</a>';
    }
    pop.innerHTML = html;
    pop.dataset.filled = '1';
  }

  // Pieces shared by the inline Playbill Liner Note and the phone bottom sheet.
  function linerParts(item, sfx) {
    var a = esc(item.aname);
    var id = esc(item.id);
    var cur = markState(item.id);
    var isNote = item.kind === 'note';

    var tags = (item.tags || []).map(function (tg) {
      return '<span class="tag-chip' + (tg === 'Off-season' ? ' tag-off' : '') + '">' + esc(tg) + '</span>';
    }).join(' ');

    var facts = (item.facts || []).map(function (f) {
      return '<div><span class="fact-label">' + esc(f[0]) + '</span><p class="fact-value">' + esc(f[1]) + '</p></div>';
    }).join('');

    var placeHTML = '';
    if (item.venue) {
      var maps = '<div class="maps-row">' +
        '<a class="btn-quiet" href="' + esc(mapGoogle(item.venue)) + '" target="_blank" rel="noopener" aria-label="Maps (Google): ' + esc(item.venue) + ' (' + a + ')">Maps (Google)</a>' +
        '<a class="btn-quiet" href="' + esc(mapApple(item.venue)) + '" target="_blank" rel="noopener" aria-label="Maps (Apple): ' + esc(item.venue) + ' (' + a + ')">Maps (Apple)</a>' +
        '</div>';
      placeHTML = '<div><span class="fact-label">' + (item.kind === 'seasonal' ? 'Location' : 'Venue') + '</span><p class="fact-value">' + esc(item.venue) + '</p>' + maps + '</div>';
    }

    var bios = (item.bios || []).map(function (b) {
      var srcUrl = D.safeSource(b.source);
      var host = sourceHost(srcUrl);
      var src = (srcUrl && host)
        ? '<p class="liner-source">Source: <a href="' + esc(srcUrl) + '" target="_blank" rel="noopener" aria-label="Source: ' + esc(host) + ' for ' + a + (b.title && b.title !== 'Who is this?' ? ' (' + esc(b.title) + ')' : '') + '">' + esc(host) + '</a></p>'
        : '';
      return '<h4>' + esc(b.title || 'About') + '</h4><p>' + esc(b.text) + '</p>' + src;
    }).join('');

    var tl = esc(item.ticketLabel || 'Tickets');
    var relAttr = item.ticket.affiliate ? 'noopener sponsored' : 'noopener';
    var acts = item.ticket.ok
      ? '<a class="btn-primary primary" href="' + esc(item.ticket.href) + '" target="_blank" rel="' + relAttr + '" data-title="' + a + '" aria-label="' + tl + ' for ' + a + sfx + '">' + tl + '</a>'
      : '';
    if (!isNote) {
      acts += '<button type="button" class="btn-going b going' + (cur === 'going' ? ' on' : '') + '" data-pick="going" data-show="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-pressed="' + String(cur === 'going') + '" aria-label="' + esc(markLabel('going', cur === 'going')) + ': ' + a + sfx + '">' + markLabel('going', cur === 'going') + '</button>' +
        '<button type="button" class="btn-interested b interested' + (cur === 'interested' ? ' on' : '') + '" data-pick="interested" data-show="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-pressed="' + String(cur === 'interested') + '" aria-label="' + esc(markLabel('interested', cur === 'interested')) + ': ' + a + sfx + '">' + markLabel('interested', cur === 'interested') + '</button>';
    }
    acts += '<button type="button" class="btn-quiet b share" data-share="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-label="Share ' + a + sfx + '">Share</button>';
    if (!isNote) {
      acts += '<button type="button" class="btn-quiet b ics" data-ics="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-label="Add to Apple Calendar: ' + a + sfx + '">Add to Apple Calendar</button>' +
        '<a class="btn-quiet b gcal" data-gcal="' + id + '" data-id="' + id + '" data-title="' + a + '" href="' + esc(googleCalHref(item, cur)) + '" target="_blank" rel="noopener" aria-label="Add to Google Calendar: ' + a + sfx + '">Add to Google Calendar</a>';
    }
    acts += D.ftcHTML(item.ticket, 'liner-ftc');
    return { tags: tags, facts: facts, placeHTML: placeHTML, bios: bios, acts: acts };
  }

  function fillLiner(note) {
    if (note.dataset.filled) return;
    var item = D.itemsById[note.dataset.itemId];
    if (!item) return;
    var a = esc(item.aname);
    var t = esc(item.title);
    var parts = linerParts(item, ' (detail)');

    note.innerHTML =
      '<div class="liner-top"><span class="liner-eyebrow">Playbill Liner Note</span>' +
        '<button type="button" class="btn-quiet" data-close-liner="' + esc(note.id) + '" aria-label="Back to list from ' + a + ' details">← Back to list</button></div>' +
      '<div class="liner-header"><h3 class="liner-title">' + t + '</h3>' + parts.tags + '</div>' +
      '<div class="liner-facts">' + parts.facts + parts.placeHTML + '</div>' +
      (item.noteText ? '<p class="liner-note-text">' + esc(item.noteText) + '</p>' : '') +
      (parts.bios ? '<div class="liner-bio">' + parts.bios + '</div>' : '') +
      '<div class="liner-actions">' + parts.acts + '</div>';
    note.dataset.filled = '1';
  }

  // ---- Filtering & View state ----
  var subtitleEl = document.getElementById('mast-subtitle');
  var heroLiveEl = document.getElementById('hero-live');
  var V = {
    active: D.defaultWeek || 'this',
    range: null,
    noun: D.noun,
    noun1: D.noun1
  };
  var SUB_MAP = {
    this: page === 'seasonal' ? D.subtitle : D.subtitle + ', This Week',
    next: page === 'seasonal' ? D.subtitle : D.subtitle + ', Next Week',
    later: page === 'seasonal' ? D.subtitle : D.subtitle + ', Later'
  };

  var q = view.querySelector('[data-filter="q"]');
  var f1 = view.querySelector('[data-filter="venue"],[data-filter="team"],[data-filter="type"]');
  var genre = view.querySelector('[data-filter="genre"]');
  var mine = view.querySelector('[data-filter="mine"]');
  var newChk = view.querySelector('[data-filter="new"]');
  var clearBtn = view.querySelector('[data-clear]');
  var resultCount = view.querySelector('.result-count');
  var liveCount = view.querySelector('#result-live');
  var lastLive = '';
  var filterEmpty = view.querySelector('[data-filter-empty]');
  var panelEls = {};
  Array.prototype.forEach.call(view.querySelectorAll('.week-panel'), function (pn) { panelEls[pn.dataset.weekPanel] = pn; });
  var ROWS = D.rows;
  var pstate = {};
  var rFrom = view.querySelector('#r-from');
  var rTo = view.querySelector('#r-to');
  var rangeChips = Array.prototype.slice.call(view.querySelectorAll('[data-range-from]'));
  var goBtn = view.querySelector('[data-range-go]');
  var backBtn = view.querySelector('[data-range-back]');
  var activeBadge = view.querySelector('[data-filter-active]');
  var quickTiles = Array.prototype.slice.call(view.querySelectorAll('[data-quick-from]'));
  var weekTiles = Array.prototype.slice.call(view.querySelectorAll('[data-tile-week]'));
  var gchips = Array.prototype.slice.call(view.querySelectorAll('.gchip'));
  var chipTarget = page === 'concerts' ? genre : f1;
  var datesPop = view.querySelector('.dates-pop');
  var datesBtn = view.querySelector('.dates-pop-btn');

  function anyFilterOn() {
    return Boolean(
      (q && q.value.trim()) ||
      (f1 && f1.value) ||
      (genre && genre.value) ||
      (mine && mine.value) ||
      (newChk && newChk.checked)
    );
  }

  function filterState() {
    return {
      key: f1 ? f1.dataset.filter : '',
      val: f1 ? f1.value : '',
      genre: genre ? genre.value : '',
      onlyNew: Boolean(newChk && newChk.checked),
      mine: mine ? mine.value : ''
    };
  }

  // ---- On-demand panels: only the window being shown is built; later day groups come in chunks ----
  function showPanel(key, list, filtered) {
    var el = panelEls[key];
    if (!el) return;
    el.hidden = false;
    var sig = (filtered ? 'f' : 'n') + '|' + list.length + '|' + list.map(function (it) { return it.id; }).join(',');
    var st = pstate[key];
    if (st && st.sig === sig) { initQaRoving(el); return; }
    var r = D.renderPanel(key, list, { filtered: filtered });
    el.innerHTML = r.html;
    initQaRoving(el);
    pstate[key] = { sig: sig, chunks: r.chunks, revealed: 0, total: r.total };
  }
  function clearPanel(key) {
    var el = panelEls[key];
    if (!el) return;
    el.hidden = true;
    if (pstate[key]) { el.innerHTML = ''; delete pstate[key]; }
  }
  function revealNext(key, focus) {
    var st = pstate[key], el = panelEls[key];
    if (!st || !el || st.revealed >= st.chunks.length) return false;
    var ch = st.chunks[st.revealed++];
    var batch = el.querySelector('[data-batch]');
    if (!batch) return false;
    batch.insertAdjacentHTML('beforeend', ch.html);
    initQaRoving(batch);
    var btn = el.querySelector('[data-show-more]');
    var meta = btn && btn.querySelector('.show-more-meta');
    if (meta) meta.textContent = '(' + ch.through + ' of ' + st.total + ' shown)';
    var row = el.querySelector('.show-more-row');
    var added = batch.lastElementChild;
    if (st.revealed >= st.chunks.length && row && row.parentNode) row.parentNode.removeChild(row);
    if (focus && added) {
      var first = added.querySelector('.show-item .show-title-btn');
      if (first) first.focus({ preventScroll: true });
    }
    return true;
  }

  function syncQuickAndTiles() {
    quickTiles.forEach(function (c) {
      var on = Boolean(V.range && V.range.from === c.dataset.quickFrom && V.range.to === c.dataset.quickTo);
      c.setAttribute('aria-pressed', String(on));
    });
    var anyRangeTile = quickTiles.some(function (c) { return c.getAttribute('aria-pressed') === 'true'; });
    weekTiles.forEach(function (tile) {
      var w = tile.dataset.tileWeek;
      tile.setAttribute('aria-pressed', String(!V.range && !anyRangeTile && V.active === w));
    });
    if (datesBtn) datesBtn.classList.toggle('is-dated', Boolean(V.range));
  }

  function syncChips() {
    if (!chipTarget) return;
    gchips.forEach(function (c) {
      c.setAttribute('aria-pressed', String((c.dataset.chip || '') === chipTarget.value));
    });
  }

  var onUpdateHooks = [];

  function update() {
    var toks = q ? queryTokens(q.value) : [];
    var f = filterState();
    var t = LOGIC.tally(ROWS, f, toks, V.range);
    var counts = t.counts;
    var rangeTotal = t.rangeTotal;
    var filtered = anyFilterOn() || Boolean(V.range);

    D.panelKeys.forEach(function (key) {
      var visible = V.range ? (page === 'seasonal' ? key === 'all' : key !== 'all') : key === V.active;
      if (visible) showPanel(key, LOGIC.panelList(ROWS, key, f, toks, V.range), filtered);
      else clearPanel(key);
    });

    var anyF = anyFilterOn();
    var activeCount = V.range ? rangeTotal : (counts[V.active] || 0);
    if (filterEmpty) filterEmpty.hidden = !((anyF || V.range) && activeCount === 0);

    var labels = { this: 'This Week', next: 'Next Week', later: 'Later' };
    var msg;
    if (V.range) {
      msg = 'Showing ' + rangeTotal + ' ' + (rangeTotal === 1 ? V.noun1 : V.noun) +
        (V.range.from === V.range.to
          ? ' on ' + fmtShort(V.range.from)
          : (V.range.to >= '2099-01-01'
            ? ' from ' + fmtShort(V.range.from) + ' on'
            : ' from ' + fmtShort(V.range.from) + ' to ' + fmtShort(V.range.to)));
    } else {
      msg = 'Showing ' + activeCount + ' ' + (activeCount === 1 ? V.noun1 : V.noun) + ' · ' + labels[V.active];
    }
    if (resultCount) resultCount.textContent = msg;
    // Spoken copy sits outside the chapter bar (hidden on phones and at high zoom); only changes are announced.
    if (liveCount && msg !== lastLive) { lastLive = msg; liveCount.textContent = msg; }

    if (activeBadge) {
      var nOn = (q && q.value.trim() ? 1 : 0) + (f1 && f1.value ? 1 : 0) + (genre && genre.value ? 1 : 0) +
        (mine && mine.value ? 1 : 0) + (newChk && newChk.checked ? 1 : 0) + (V.range ? 1 : 0);
      activeBadge.hidden = nOn === 0;
      activeBadge.textContent = nOn ? ' · ' + nOn + ' on' : '';
    }

    if (subtitleEl) {
      subtitleEl.textContent = V.range ? D.subtitle : (SUB_MAP[V.active] || D.subtitle);
    }

    syncQuickAndTiles();
    syncChips();
    onUpdateHooks.forEach(function (fn) { fn(counts); });
  }

  // ---- Wire filter, tab, chip, tile, date range controls ----
  gchips.forEach(function (c) {
    c.addEventListener('click', function () {
      if (!chipTarget) return;
      var v = c.dataset.chip || '';
      chipTarget.value = (chipTarget.value === v) ? '' : v;
      chipTarget.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });

  var qTimer = 0;
  if (q) {
    // typing is debounced so a long search does not rebuild the list on every key
    q.addEventListener('input', function () { clearTimeout(qTimer); qTimer = setTimeout(update, 140); });
    q.addEventListener('change', function () { clearTimeout(qTimer); update(); });
  }
  [f1, genre, mine, newChk].forEach(function (el) {
    if (!el) return;
    el.addEventListener('input', update);
    el.addEventListener('change', update);
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      if (q) q.value = '';
      if (f1) f1.value = '';
      if (genre) genre.value = '';
      if (mine) mine.value = '';
      if (newChk) newChk.checked = false;
      V.range = null;
      rangeChips.forEach(function (c) { c.setAttribute('aria-pressed', 'false'); });
      if (rFrom && rFrom.defaultValue) rFrom.value = rFrom.defaultValue;
      if (rTo && rTo.defaultValue) rTo.value = rTo.defaultValue;
      update();
    });
  }

  rangeChips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      if (rFrom) rFrom.value = chip.dataset.rangeFrom;
      if (rTo) rTo.value = chip.dataset.rangeTo;
      rangeChips.forEach(function (c) { c.setAttribute('aria-pressed', String(c === chip)); });
    });
  });

  if (goBtn) {
    goBtn.addEventListener('click', function () {
      var f = (rFrom && rFrom.value) || TODAY;
      var t = (rTo && rTo.value) || D.addMonths(TODAY, 6);
      if (f > t) { var tmp = f; f = t; t = tmp; }
      V.range = { from: f, to: t };
      if (datesPop && !window.matchMedia('(max-width: 600px)').matches) datesPop.open = false;
      update();
    });
  }

  if (backBtn) {
    backBtn.addEventListener('click', function () {
      V.range = null;
      rangeChips.forEach(function (c) { c.setAttribute('aria-pressed', 'false'); });
      if (rFrom && rFrom.defaultValue) rFrom.value = rFrom.defaultValue;
      if (rTo && rTo.defaultValue) rTo.value = rTo.defaultValue;
      if (datesPop && !window.matchMedia('(max-width: 600px)').matches) datesPop.open = false;
      update();
    });
  }

  quickTiles.forEach(function (chip) {
    chip.addEventListener('click', function () {
      if (chip.getAttribute('aria-pressed') === 'true') {
        V.range = null;
        if (rFrom && rFrom.defaultValue) rFrom.value = rFrom.defaultValue;
        if (rTo && rTo.defaultValue) rTo.value = rTo.defaultValue;
      } else {
        V.range = { from: chip.dataset.quickFrom, to: chip.dataset.quickTo };
        if (rFrom) rFrom.value = V.range.from;
        if (rTo) rTo.value = V.range.to;
      }
      rangeChips.forEach(function (c) { c.setAttribute('aria-pressed', 'false'); });
      update();
    });
  });

  // Pick a week window (This week / Next week / Later) and drop any custom date range.
  function selectWeek(week) {
    if (!week) return;
    V.range = null;
    V.active = week;
    if (rFrom && rFrom.defaultValue) rFrom.value = rFrom.defaultValue;
    if (rTo && rTo.defaultValue) rTo.value = rTo.defaultValue;
    rangeChips.forEach(function (c) { c.setAttribute('aria-pressed', 'false'); });
    update();
  }
  weekTiles.forEach(function (tile) {
    // "Next week" box: press again to go back to the default week.
    tile.addEventListener('click', function () {
      var w = tile.dataset.tileWeek;
      selectWeek(!V.range && V.active === w ? (D.defaultWeek || 'this') : w);
    });
  });

  view.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-show-more]');
    if (!btn) return;
    var panel = btn.closest('.week-panel');
    if (panel) revealNext(panel.dataset.weekPanel, true);
  });

  // ---- Liner toggle, Action choosers, Marks, Share, ICS, GCal, Just Announced jump ----
  function motionReduced() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  // Details panel: the grid-rows trick needs one clipping child, so the filled content is wrapped once.
  function wrapLiner(note) {
    if (note.querySelector(':scope > .liner-clip')) return;
    var clip = document.createElement('div');
    clip.className = 'liner-clip';
    while (note.firstChild) clip.appendChild(note.firstChild);
    note.appendChild(clip);
  }
  function linerIsOpen(note) {
    return note.dataset.linerOpen === '1';
  }
  function toggleLiner(linerId, forceOpen) {
    var note = document.getElementById(linerId);
    if (!note) return;
    fillLiner(note);
    wrapLiner(note);
    var item = note.closest('.show-item');
    var titleBtn = item ? item.querySelector('.show-title-btn') : null;
    var open = typeof forceOpen === 'boolean' ? forceOpen : !linerIsOpen(note);
    var wasInsideNote = note.contains(document.activeElement);
    var reduce = motionReduced();
    note.dataset.linerOpen = open ? '1' : '0';
    clearTimeout(note._linerTimer);
    if (open) {
      note.hidden = false;
      note.removeAttribute('inert');
      if (reduce) {
        note.classList.add('is-open');
      } else {
        // paint the closed state first, then open on the next frame so the transition runs
        void note.offsetHeight;
        requestAnimationFrame(function () {
          if (linerIsOpen(note)) note.classList.add('is-open');
        });
      }
    } else {
      note.classList.remove('is-open');
      note.setAttribute('inert', '');
      if (reduce) {
        note.hidden = true;
      } else {
        note._linerTimer = setTimeout(function () {
          if (!linerIsOpen(note)) note.hidden = true;
        }, 280);
      }
    }
    if (item) {
      item.querySelectorAll('[aria-controls="' + cssEsc(linerId) + '"]').forEach(function (ctrl) {
        ctrl.setAttribute('aria-expanded', String(open));
      });
    } else if (titleBtn) {
      titleBtn.setAttribute('aria-expanded', String(open));
    }
    if (!open && titleBtn && (wasInsideNote || forceOpen === false)) {
      titleBtn.focus({ preventScroll: true });
    }
    if (open) note.scrollIntoView({ block: 'nearest' });
  }

  function getOpenChooser() {
    return document.querySelector('.qa-group.is-open');
  }
  function closeChooser(group, refocusTrigger) {
    if (!group) return;
    var trigger = group.querySelector('[data-qa-trigger]');
    var pop = group.querySelector('.qa-pop');
    var wasOpen = group.classList.contains('is-open');
    if (pop) {
      pop.classList.remove('is-shown');
      clearTimeout(pop._hideTimer);
      if (motionReduced()) {
        pop.hidden = true;
      } else {
        pop._hideTimer = setTimeout(function () {
          if (!pop.classList.contains('is-shown')) pop.hidden = true;
        }, 200);
      }
    }
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    group.classList.remove('is-open');
    if (refocusTrigger && wasOpen && trigger && trigger.focus) {
      trigger.focus({ preventScroll: true });
    }
  }
  function closeAllChoosers(refocusTrigger, exceptGroup) {
    document.querySelectorAll('.qa-group.is-open').forEach(function (g) {
      if (g !== exceptGroup) closeChooser(g, refocusTrigger);
    });
  }
  function openChooser(group, focusFirst) {
    if (!group) return;
    closeAllChoosers(false, group);
    var trigger = group.querySelector('[data-qa-trigger]');
    var pop = group.querySelector('.qa-pop');
    if (!pop || !trigger) return;
    fillChooser(pop);
    clearTimeout(pop._hideTimer);
    pop.hidden = false;
    if (motionReduced()) {
      pop.classList.add('is-shown');
    } else {
      void pop.offsetHeight;
      requestAnimationFrame(function () {
        if (!pop.hidden) pop.classList.add('is-shown');
      });
    }
    trigger.setAttribute('aria-expanded', 'true');
    group.classList.add('is-open');
    if (focusFirst) {
      var first = pop.querySelector('.qa-choice');
      if (first && first.focus) first.focus({ preventScroll: true });
    }
  }

  // ---- Details & bio upgrade: desktop hover-to-peek card + phone bottom sheet ----
  function useSheet() {
    return Boolean(window.matchMedia && window.matchMedia('(max-width: 700px), (pointer: coarse)').matches);
  }
  function canHoverPeek() {
    return Boolean(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches) && !useSheet();
  }
  function itemForButton(btn) {
    var card = btn && btn.closest ? btn.closest('.show-item') : null;
    return card ? D.itemsById[card.dataset.id] : null;
  }
  function clipText(text, max) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    var cut = t.slice(0, max);
    var sp = cut.lastIndexOf(' ');
    return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.\-\u2013\u2014]+$/, '') + '\u2026';
  }

  var peek = { el: null, btn: null, openTimer: 0, closeTimer: 0, hideTimer: 0 };
  function peekEl() {
    if (peek.el) return peek.el;
    var el = document.createElement('div');
    el.className = 'dpeek';
    el.id = 'dpeek';
    el.setAttribute('role', 'tooltip');
    el.hidden = true;
    el.addEventListener('pointerenter', function (e) {
      if (e.pointerType === 'mouse') clearTimeout(peek.closeTimer);
    });
    el.addEventListener('pointerleave', function (e) {
      if (e.pointerType === 'mouse') schedulePeekClose();
    });
    document.body.appendChild(el);
    peek.el = el;
    return el;
  }
  function peekOpen() {
    return Boolean(peek.el && !peek.el.hidden && peek.el.classList.contains('is-shown'));
  }
  function hidePeek(immediate) {
    clearTimeout(peek.openTimer);
    clearTimeout(peek.closeTimer);
    var el = peek.el;
    if (!el || el.hidden) { peek.btn = null; return; }
    el.classList.remove('is-shown');
    if (peek.btn) peek.btn.removeAttribute('aria-describedby');
    peek.btn = null;
    clearTimeout(peek.hideTimer);
    if (immediate || motionReduced()) {
      el.hidden = true;
    } else {
      peek.hideTimer = setTimeout(function () { if (!el.classList.contains('is-shown')) el.hidden = true; }, 200);
    }
  }
  function schedulePeekClose() {
    clearTimeout(peek.closeTimer);
    peek.closeTimer = setTimeout(function () { hidePeek(false); }, 200);
  }
  function showPeek(btn) {
    if (!canHoverPeek() || !btn.isConnected) return;
    if (btn.getAttribute('aria-expanded') === 'true') return;
    if (sheetState.open) return;
    var item = itemForButton(btn);
    if (!item) return;
    var el = peekEl();
    clearTimeout(peek.hideTimer);
    var facts = (item.facts || []).map(function (f) {
      return '<p class="dpeek-fact"><span class="dpeek-label">' + esc(f[0]) + '</span> ' + esc(f[1]) + '</p>';
    }).join('');
    if (item.venue) facts += '<p class="dpeek-fact"><span class="dpeek-label">' + (item.kind === 'seasonal' ? 'Location' : 'Venue') + '</span> ' + esc(item.venue) + '</p>';
    var bioText = (item.bios && item.bios.length && item.bios[0].text) || item.noteText || item.summary || '';
    el.innerHTML =
      '<p class="dpeek-title">' + esc(item.title) + '</p>' +
      '<div class="dpeek-facts">' + facts + '</div>' +
      (bioText ? '<p class="dpeek-bio">' + esc(clipText(bioText, 320)) + '</p>' : '') +
      '<p class="dpeek-hint">Click ' + esc(btn.querySelector('.qa-label') ? btn.querySelector('.qa-label').textContent : 'Details') + ' for the full write-up and actions.</p>';
    el.classList.remove('is-shown');
    el.hidden = false;
    // measure, then place: below the pill by default, above when there is no room, clamped to the viewport
    var r = btn.getBoundingClientRect();
    var vw = document.documentElement.clientWidth;
    var vh = window.innerHeight;
    var w = el.offsetWidth;
    var hgt = el.offsetHeight;
    var left = Math.max(12, Math.min(r.left, vw - w - 12));
    var top = r.bottom + 2;
    if (top + hgt > vh - 12 && r.top - 2 - hgt >= 12) top = r.top - 2 - hgt;
    top = Math.max(12, Math.min(top, vh - hgt - 12));
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(top) + 'px';
    el.dataset.side = top >= r.bottom ? 'below' : 'above';
    peek.btn = btn;
    btn.setAttribute('aria-describedby', 'dpeek');
    if (motionReduced()) {
      el.classList.add('is-shown');
    } else {
      void el.offsetHeight;
      requestAnimationFrame(function () { if (peek.btn === btn) el.classList.add('is-shown'); });
    }
  }
  document.addEventListener('pointerover', function (e) {
    if (e.pointerType !== 'mouse' || !e.target || !e.target.closest) return;
    var btn = e.target.closest('.qa-details');
    if (!btn || (e.relatedTarget && btn.contains(e.relatedTarget))) return;
    clearTimeout(peek.closeTimer);
    if (peek.btn === btn && peekOpen()) return;
    clearTimeout(peek.openTimer);
    peek.openTimer = setTimeout(function () { showPeek(btn); }, 200);
  });
  document.addEventListener('pointerout', function (e) {
    if (e.pointerType !== 'mouse' || !e.target || !e.target.closest) return;
    var btn = e.target.closest('.qa-details');
    if (!btn || (e.relatedTarget && btn.contains(e.relatedTarget))) return;
    clearTimeout(peek.openTimer);
    if (peek.btn === btn) schedulePeekClose();
  });
  window.addEventListener('scroll', function () { if (peek.el && !peek.el.hidden) hidePeek(true); else clearTimeout(peek.openTimer); }, { passive: true });
  window.addEventListener('resize', function () { hidePeek(true); });

  var sheetState = { open: false, el: null, trigger: null, inerted: [], timer: 0 };
  function sheetEl() {
    if (sheetState.el) return sheetState.el;
    var wrap = document.createElement('div');
    wrap.className = 'dsheet';
    wrap.id = 'dsheet';
    wrap.hidden = true;
    wrap.innerHTML =
      '<div class="dsheet-backdrop" data-sheet-close></div>' +
      '<section class="dsheet-panel" role="dialog" aria-modal="true" aria-labelledby="dsheet-title" tabindex="-1">' +
        '<div class="dsheet-handle" aria-hidden="true"></div>' +
        '<button type="button" class="dsheet-x" data-sheet-close aria-label="Close details"><span aria-hidden="true">\u00d7</span></button>' +
        '<div class="dsheet-body"></div>' +
        '<div class="dsheet-foot"></div>' +
      '</section>';
    document.body.appendChild(wrap);
    sheetState.el = wrap;
    return wrap;
  }
  function setBackgroundInert(on) {
    if (on) {
      sheetState.inerted = [];
      Array.prototype.forEach.call(document.body.children, function (c) {
        if (c === sheetState.el || c.id === 'toast' || c.tagName === 'SCRIPT' || c.tagName === 'STYLE' || c.tagName === 'LINK' || c.tagName === 'NOSCRIPT') return;
        if (c.hasAttribute('inert')) return;
        c.setAttribute('inert', '');
        sheetState.inerted.push(c);
      });
    } else {
      sheetState.inerted.forEach(function (c) { c.removeAttribute('inert'); });
      sheetState.inerted = [];
    }
  }
  function openSheet(btn) {
    var item = itemForButton(btn);
    if (!item) return false;
    hidePeek(true);
    closeAllChoosers(false);
    var wrap = sheetEl();
    var parts = linerParts(item, ' (details sheet)');
    wrap.querySelector('.dsheet-panel').setAttribute('aria-labelledby', 'dsheet-title');
    var body = wrap.querySelector('.dsheet-body');
    body.innerHTML =
      '<div class="dsheet-head"><h3 class="dsheet-title" id="dsheet-title">' + esc(item.title) + '</h3>' + parts.tags + '</div>' +
      '<div class="liner-facts">' + parts.facts + parts.placeHTML + '</div>' +
      (item.noteText ? '<p class="liner-note-text">' + esc(item.noteText) + '</p>' : '') +
      (parts.bios ? '<div class="liner-bio">' + parts.bios + '</div>' : '');
    wrap.querySelector('.dsheet-foot').innerHTML = '<div class="liner-actions">' + parts.acts + '</div>';
    body.scrollTop = 0;
    sheetState.trigger = btn;
    sheetState.open = true;
    clearTimeout(sheetState.timer);
    var scrollY = window.pageYOffset;
    setBackgroundInert(true);
    wrap.hidden = false;
    document.documentElement.classList.add('dsheet-lock');
    btn.setAttribute('aria-expanded', 'true');
    var panel = wrap.querySelector('.dsheet-panel');
    if (motionReduced()) {
      wrap.classList.add('is-open');
    } else {
      void wrap.offsetHeight;
      requestAnimationFrame(function () { if (sheetState.open) wrap.classList.add('is-open'); });
    }
    panel.focus({ preventScroll: true });
    if (window.pageYOffset !== scrollY) window.scrollTo(0, scrollY);
    return true;
  }
  function closeSheet() {
    if (!sheetState.open) return;
    var wrap = sheetState.el;
    var trig = sheetState.trigger;
    var scrollY = window.pageYOffset;
    sheetState.open = false;
    wrap.classList.remove('is-open');
    var finish = function () {
      if (sheetState.open) return;
      wrap.hidden = true;
      wrap.querySelector('.dsheet-body').innerHTML = '';
      wrap.querySelector('.dsheet-foot').innerHTML = '';
    };
    clearTimeout(sheetState.timer);
    if (motionReduced()) finish(); else sheetState.timer = setTimeout(finish, 280);
    setBackgroundInert(false);
    document.documentElement.classList.remove('dsheet-lock');
    if (trig) {
      trig.setAttribute('aria-expanded', 'false');
      if (trig.isConnected) trig.focus({ preventScroll: true });
    }
    sheetState.trigger = null;
    if (window.pageYOffset !== scrollY) window.scrollTo(0, scrollY);
  }
  // Split-pane hook (grh-split.js): open the same accessible bottom sheet with custom content.
  function openSheetHTML(trigger, bodyHTML, footHTML) {
    hidePeek(true);
    closeAllChoosers(false);
    var wrap = sheetEl();
    var body = wrap.querySelector('.dsheet-body');
    body.innerHTML = bodyHTML;
    wrap.querySelector('.dsheet-foot').innerHTML = footHTML;
    wrap.querySelector('.dsheet-panel').setAttribute('aria-labelledby', 'sp-title-sheet');
    body.scrollTop = 0;
    sheetState.trigger = trigger;
    sheetState.open = true;
    clearTimeout(sheetState.timer);
    var scrollY = window.pageYOffset;
    setBackgroundInert(true);
    wrap.hidden = false;
    document.documentElement.classList.add('dsheet-lock');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    var panel = wrap.querySelector('.dsheet-panel');
    if (motionReduced()) wrap.classList.add('is-open');
    else { void wrap.offsetHeight; requestAnimationFrame(function () { if (sheetState.open) wrap.classList.add('is-open'); }); }
    panel.focus({ preventScroll: true });
    if (window.pageYOffset !== scrollY) window.scrollTo(0, scrollY);
    return wrap;
  }
  window.GRH_UI = {
    openSheetHTML: openSheetHTML,
    closeSheet: closeSheet,
    sheetOpen: function () { return sheetState.open; },
    onUpdate: function (fn) { onUpdateHooks.push(fn); },
    mapGoogle: mapGoogle,
    mapApple: mapApple,
    markState: markState,
    markLabel: markLabel,
    syncPickUI: syncPickUI
  };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (sheetState.open) { e.preventDefault(); closeSheet(); return; }
      if (peek.el && !peek.el.hidden) { e.preventDefault(); hidePeek(false); return; }
    }
    if (e.key === 'Tab' && sheetState.open) {
      var panel = sheetState.el.querySelector('.dsheet-panel');
      var f = Array.prototype.slice.call(panel.querySelectorAll('a[href], button:not([disabled])')).filter(function (x) { return x.getClientRects().length; });
      if (!f.length) { e.preventDefault(); return; }
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }, true);

  // Deep-link / profile pick / Just Announced opener (exposes GRPane.openId for profiles.js)
  function openId(id, opts) {
    opts = opts || {};
    if (!id || !Object.prototype.hasOwnProperty.call(D.itemsById, id)) return false;
    var item = D.itemsById[id];
    if (V.range) {
      V.range = null;
      if (rFrom && rFrom.defaultValue) rFrom.value = rFrom.defaultValue;
      if (rTo && rTo.defaultValue) rTo.value = rTo.defaultValue;
    }
    var key = page === 'seasonal'
      ? ((item.weeks || []).indexOf(V.active) !== -1 ? V.active : (item.weeks || [])[0])
      : item.wk;
    if (!key) return false;
    V.active = key;
    // If the listing is filtered out, clear filters so the requested listing is reachable
    if (anyFilterOn() && !LOGIC.rowMatchesBase(item, filterState(), q ? queryTokens(q.value) : []) && clearBtn) clearBtn.click();
    update();
    var sel = '.week-panel:not([hidden]) .show-item[data-id="' + cssEsc(id) + '"]';
    var targetRow = view.querySelector(sel);
    while (!targetRow && revealNext(key, false)) targetRow = view.querySelector(sel);
    if (!targetRow) return false;
    var rm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var sp = window.GRHSplit;
    var split = !!(sp && typeof sp.reveal === 'function');
    if (!split) {
      var lid = targetRow.dataset.liner;
      if (lid) toggleLiner(lid, true);
    }
    targetRow.scrollIntoView({ behavior: (rm || opts.instant) ? 'auto' : 'smooth', block: opts.instant ? 'center' : 'start' });
    if (split) sp.reveal(id, targetRow, { sheet: !!opts.sheet });
    targetRow.classList.remove('mp-hl');
    void targetRow.offsetWidth;
    targetRow.classList.add('mp-hl');
    setTimeout(function () { targetRow.classList.remove('mp-hl'); }, 2400);
    return true;
  }
  window.GRPane = window.GRPane || {};
  window.GRPane.openId = openId;

  // Dynamic Google Calendar link with current mark prefix
  function gcalFix(ev) {
    var a = ev.target && ev.target.closest && ev.target.closest('a[data-gcal]');
    if (!a) return;
    var item = D.itemsById[a.dataset.gcal];
    if (item) a.href = googleCalHref(item, markState(item.id));
  }
  document.addEventListener('click', gcalFix, true);
  document.addEventListener('auxclick', gcalFix, true);
  document.addEventListener('contextmenu', gcalFix, true);

  document.addEventListener('click', async function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var openGrp = getOpenChooser();
    if (openGrp && !openGrp.contains(t)) {
      closeChooser(openGrp, false);
    }

    var qaTrig = t.closest('[data-qa-trigger]');
    if (qaTrig) {
      var trigGrp = qaTrig.closest('.qa-group');
      if (trigGrp) {
        if (trigGrp.classList.contains('is-open')) closeChooser(trigGrp, false);
        else openChooser(trigGrp, false);
      }
      return;
    }

    var jump = t.closest('[data-jump-id]');
    if (jump) {
      var justDet = jump.closest('.just-box');
      if (openId(jump.dataset.jumpId)) {
        e.preventDefault();
        if (justDet) justDet.open = false;
      }
      return;
    }

    var titleBtn = t.closest('.show-title-btn');
    if (titleBtn) {
      toggleLiner(titleBtn.getAttribute('aria-controls'));
      return;
    }

    var sheetClose = t.closest('[data-sheet-close]');
    if (sheetClose) {
      closeSheet();
      return;
    }

    var toggleBtn = t.closest('[data-toggle-liner]');
    if (toggleBtn) {
      hidePeek(true);
      // Phones and touch screens: Details & bio opens a compact bottom sheet instead of pushing the list down.
      if (toggleBtn.classList.contains('qa-details') && toggleBtn.getAttribute('aria-expanded') !== 'true' && useSheet() && openSheet(toggleBtn)) return;
      toggleLiner(toggleBtn.dataset.toggleLiner);
      return;
    }

    var closeBtn = t.closest('[data-close-liner]');
    if (closeBtn) {
      toggleLiner(closeBtn.dataset.closeLiner, false);
      return;
    }

    var pickBtn = t.closest('button[data-pick]');
    if (pickBtn) {
      var showId = pickBtn.dataset.id || pickBtn.dataset.show;
      if (window.Marks && Marks.handle(pickBtn)) {
        syncPickUI(showId);
        if (mine && mine.value) update();
      }
      return;
    }

    var shareBtn = t.closest('[data-share]');
    if (shareBtn) {
      var sid = shareBtn.dataset.share;
      var item = D.itemsById[sid];
      var url = D.eventUrl ? D.eventUrl(sid) : D.siteUrl + '#' + sid;
      var shareTitle = item ? (item.title + (item.venue ? ' at ' + item.venue : '') + (item.date ? ', ' + D.fmtShortWd(item.date) : '')) : (shareBtn.dataset.title || document.title);
      if (navigator.share) {
        try {
          await navigator.share({ title: shareTitle, text: shareTitle + ' — Grand Rapids Happenings', url: url });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try { await navigator.clipboard.writeText(url); showToast('Link copied!'); return; } catch (err2) {}
      }
      window.prompt('Copy this link:', url);
      return;
    }

    var icsBtn = t.closest('[data-ics]');
    if (icsBtn) {
      var icsGrp = icsBtn.closest('.qa-group');
      if (icsGrp) closeChooser(icsGrp, true);
      var it = D.itemsById[icsBtn.dataset.ics];
      if (it) downloadIcs(it);
      return;
    }

    var qaLink = t.closest('a.qa-choice');
    if (qaLink) {
      var linkGrp = qaLink.closest('.qa-group');
      if (linkGrp) closeChooser(linkGrp, true);
      return;
    }
  });

  // Keep Just Announced summary & phone chip aria-expanded in sync with details.open
  document.addEventListener('toggle', function (e) {
    var det = e.target;
    if (!det || !det.matches || !det.matches('.just-box')) return;
    var sm = det.querySelector('summary');
    if (sm) sm.setAttribute('aria-expanded', String(det.open));
    var pJust = view.querySelector('.pchip-just');
    if (pJust) pJust.setAttribute('aria-expanded', String(det.open));
  }, true);

  document.addEventListener('keydown', function (e) {
    var target = e.target;
    var grp = target && target.closest && target.closest('.qa-group');
    if (grp) {
      var isOpen = grp.classList.contains('is-open');
      var onTrigger = Boolean(target.closest('[data-qa-trigger]'));
      var act = LOGIC.chooserKeyAction(e.key, isOpen, onTrigger);
      if (act === 'open-first') {
        e.preventDefault();
        openChooser(grp, true);
        return;
      }
      if (act === 'close-focus-trigger') {
        e.preventDefault();
        closeChooser(grp, true);
        return;
      }
      if (act === 'next' || act === 'prev') {
        var choices = Array.prototype.slice.call(grp.querySelectorAll('.qa-pop .qa-choice'));
        if (choices.length) {
          e.preventDefault();
          var idx = choices.indexOf(document.activeElement);
          var nextIdx = act === 'next'
            ? (idx + 1) % choices.length
            : (idx - 1 + choices.length) % choices.length;
          choices[nextIdx].focus({ preventScroll: true });
        }
        return;
      }
    }
    if (e.key === 'Escape') {
      var openGrp = getOpenChooser();
      if (openGrp) {
        e.preventDefault();
        closeChooser(openGrp, true);
        return;
      }
      if (datesPop && datesPop.open && !window.matchMedia('(max-width: 600px)').matches) {
        datesPop.open = false;
        if (datesBtn) datesBtn.focus();
      }
    }
  });

  document.addEventListener('focusin', function (e) {
    var openGrp = getOpenChooser();
    if (openGrp && !openGrp.contains(e.target)) {
      closeChooser(openGrp, false);
    }
  });

  document.addEventListener('focusout', function (e) {
    var openGrp = getOpenChooser();
    if (openGrp && e.relatedTarget && !openGrp.contains(e.relatedTarget)) {
      closeChooser(openGrp, false);
    }
  });

  // ---- Move search bar into hero slot ----
  (function () {
    var slot = document.getElementById('hero-search-slot');
    var bar = view.querySelector('.search-bar');
    if (slot && bar) slot.appendChild(bar);
  })();

  // ---- Sign-in nav button delegation to untouched profiles.js ----
  (function () {
    var navAcct = document.getElementById('nav-account');
    if (!navAcct) return;
    function syncAccountBtn() {
      var pill = document.querySelector('header > .mp-pill');
      if (!pill) return;
      var signed = pill.classList.contains('mp-av');
      var txt = signed ? 'Profile' : 'Sign in';
      var lbl = pill.getAttribute('aria-label') || 'Sign in or create a profile';
      // Only write when something changed: the observer below watches this header, so unguarded writes loop forever.
      if (navAcct.textContent !== txt) navAcct.textContent = txt;
      if (navAcct.classList.contains('is-signed-in') !== signed) navAcct.classList.toggle('is-signed-in', signed);
      if (navAcct.getAttribute('aria-label') !== lbl) navAcct.setAttribute('aria-label', lbl);
    }
    navAcct.addEventListener('click', function () {
      var pill = document.querySelector('header > .mp-pill');
      if (pill) pill.click();
    });
    var hdr = document.querySelector('header');
    if (hdr && typeof MutationObserver !== 'undefined') {
      var obs = new MutationObserver(syncAccountBtn);
      obs.observe(hdr, { childList: true, subtree: true, attributes: true, characterData: true });
    }
    setTimeout(syncAccountBtn, 0);
    setTimeout(syncAccountBtn, 300);
  })();

  // ---- Refresh button delegation to untouched refresh.js ----
  var refreshBtn = document.getElementById('btn-refresh');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', function () {
      if (typeof window.grhRefresh === 'function') window.grhRefresh();
      else location.reload();
    });
  }

  // ---- Roving tabindex (one tab stop per group; arrow keys move inside) ----
  var mqPhone = window.matchMedia('(max-width: 600px)');

  function makeRoving(group, itemSel, guardFn) {
    if (!group || group.dataset.rovBound) return;
    group.dataset.rovBound = '1';
    function getItems() {
      return Array.prototype.slice.call(group.querySelectorAll(itemSel)).filter(function (el) {
        return !el.hidden && !el.closest('[hidden]');
      });
    }
    function setActive(el, items) {
      items.forEach(function (b) { b.tabIndex = b === el ? 0 : -1; });
    }
    function init() {
      if (guardFn && !guardFn()) return;
      var items = getItems();
      if (items.length < 2) { items.forEach(function (b) { b.tabIndex = 0; }); return; }
      var cur = items.filter(function (b) {
        return b.getAttribute('aria-current') === 'page' || b.getAttribute('aria-pressed') === 'true';
      })[0] || items[0];
      setActive(cur, items);
    }
    init();
    group.addEventListener('focusin', function (e) {
      if (guardFn && !guardFn()) return;
      var items = getItems();
      if (items.indexOf(e.target) !== -1) setActive(e.target, items);
    });
    group.addEventListener('keydown', function (e) {
      if (guardFn && !guardFn()) return;
      var items = getItems();
      var i = items.indexOf(document.activeElement);
      if (i === -1 || items.length < 2) return;
      var n = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = items[(i + 1) % items.length];
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = items[(i - 1 + items.length) % items.length];
      if (e.key === 'Home') n = items[0];
      if (e.key === 'End') n = items[items.length - 1];
      if (n) { e.preventDefault(); setActive(n, items); n.focus(); }
    });
    return init;
  }

  makeRoving(document.querySelector('.section-nav'), 'a, button');
  makeRoving(view.querySelector('.chip-strip'), '.gchip');
  var reinitTiles = makeRoving(view.querySelector('.tile-grid'), '.tile', function () { return !mqPhone.matches; });

  // Chip strip scroll cues (desktop prev/next arrows + edge fades; phone swipe hint)
  var syncChipScroll = function () {};
  (function () {
    var csBlock = view.querySelector('.cs-block');
    if (!csBlock) return;
    var csRow = csBlock.querySelector('.cs-row');
    var strip = csBlock.querySelector('.chip-strip');
    if (!csRow || !strip) return;
    var prev = csRow.querySelector('.cs-prev');
    var next = csRow.querySelector('.cs-next');
    var hint = csBlock.querySelector('.cs-hint');

    syncChipScroll = function () {
      var edges = LOGIC.scrollEdges(strip.scrollLeft, strip.clientWidth, strip.scrollWidth);
      csRow.classList.toggle('at-start', edges.atStart);
      csRow.classList.toggle('at-end', edges.atEnd);
      csRow.classList.toggle('scrolled', edges.overflow && !edges.atStart);
      if (hint) hint.hidden = !edges.overflow;

      var prevDis = !edges.overflow || edges.atStart;
      var nextDis = !edges.overflow || edges.atEnd;
      var active = document.activeElement;
      var prevHadFocus = Boolean(prev && active === prev);
      var nextHadFocus = Boolean(next && active === next);

      if (prev) {
        prev.disabled = prevDis;
        prev.setAttribute('aria-disabled', String(prevDis));
      }
      if (next) {
        next.disabled = nextDis;
        next.setAttribute('aria-disabled', String(nextDis));
      }

      if ((prevHadFocus && prevDis) || (nextHadFocus && nextDis)) {
        if (prevHadFocus && next && !nextDis) {
          next.focus({ preventScroll: true });
        } else if (nextHadFocus && prev && !prevDis) {
          prev.focus({ preventScroll: true });
        } else {
          var chip = strip.querySelector('.gchip[tabindex="0"]') ||
            strip.querySelector('.gchip[aria-pressed="true"]') ||
            strip.querySelector('.gchip');
          if (chip && chip.focus) chip.focus({ preventScroll: true });
        }
      }
    };

    function step(dir) {
      var rm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var left = LOGIC.scrollStep(strip.clientWidth, dir);
      if (typeof strip.scrollBy === 'function') {
        strip.scrollBy({ left: left, behavior: rm ? 'auto' : 'smooth' });
      } else {
        strip.scrollLeft += left;
      }
    }

    if (prev) prev.addEventListener('click', function () { step(-1); });
    if (next) next.addEventListener('click', function () { step(1); });
    strip.addEventListener('scroll', syncChipScroll, { passive: true });
    window.addEventListener('resize', syncChipScroll);
    onUpdateHooks.push(syncChipScroll);
    syncChipScroll();
  })();

  onUpdateHooks.push(function () { restoreQaLabels(); });

  // ---- Action rows: one Tab stop per row; Left/Right/Home/End move between the actions (roving tabindex) ----
  function initQaRoving(scope) {
    var root = scope || document;
    if (!root.querySelectorAll) return;
    root.querySelectorAll('.qa-row').forEach(function (row) {
      if (row.dataset.qaRoving) return;
      row.dataset.qaRoving = '1';
      var items = function () { return Array.prototype.slice.call(row.querySelectorAll('button.qa')); };
      var list = items();
      if (list.length > 1) list.forEach(function (b, i) { b.tabIndex = i === 0 ? 0 : -1; });
      row.addEventListener('focusin', function (e) {
        var b = e.target.closest && e.target.closest('button.qa');
        if (!b || !row.contains(b)) return;
        items().forEach(function (x) { x.tabIndex = x === b ? 0 : -1; });
      });
      row.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
        if (e.target.closest && e.target.closest('.qa-pop')) return; // choices inside an open chooser keep their own keys
        var list = items();
        var i = list.indexOf(document.activeElement);
        if (i === -1 || list.length < 2) return;
        var n = e.key === 'ArrowRight' ? list[(i + 1) % list.length]
          : e.key === 'ArrowLeft' ? list[(i - 1 + list.length) % list.length]
          : e.key === 'Home' ? list[0] : list[list.length - 1];
        e.preventDefault();
        list.forEach(function (x) { x.tabIndex = x === n ? 0 : -1; });
        n.focus();
      });
    });
  }
  onUpdateHooks.push(initQaRoving);
  initQaRoving();

  // Desktop one-line filter row roving tabindex
  (function () {
    var group = view.querySelector('.command-zone > .filter-disclosure > .filter-panel');
    if (!group) return;
    function getItems() {
      return Array.prototype.slice.call(group.querySelectorAll('select, input, button, summary')).filter(function (el) {
        return !el.closest('.dates-pop-panel') && !el.closest('.sheet-foot') && !el.closest('.chip-strip-wrap') && !el.closest('.cs-block');
      });
    }
    function syncFilterRoving() {
      var items = getItems();
      if (mqPhone.matches) {
        items.forEach(function (b) { b.tabIndex = 0; });
        return;
      }
      if (items.length < 2) return;
      items.forEach(function (b, idx) { b.tabIndex = idx === 0 ? 0 : -1; });
    }
    group.addEventListener('focusin', function (e) {
      if (mqPhone.matches) return;
      var items = getItems();
      if (items.indexOf(e.target) !== -1) items.forEach(function (b) { b.tabIndex = b === e.target ? 0 : -1; });
    });
    group.addEventListener('keydown', function (e) {
      if (mqPhone.matches || e.target.tagName === 'SELECT') return;
      var items = getItems();
      var i = items.indexOf(document.activeElement);
      if (i === -1) return;
      var n = null;
      if (e.key === 'ArrowRight') n = items[(i + 1) % items.length];
      if (e.key === 'ArrowLeft') n = items[(i - 1 + items.length) % items.length];
      if (n) { e.preventDefault(); items.forEach(function (b) { b.tabIndex = b === n ? 0 : -1; }); n.focus(); }
    });
    syncFilterRoving();
    if (mqPhone.addEventListener) mqPhone.addEventListener('change', syncFilterRoving);
    else mqPhone.addListener(syncFilterRoving);
  })();

  // ---- v1.3 Phone mode (<= 600px): slim bar, one swipe row, Filters bottom sheet ----
  (function () {
    var fbtn = document.getElementById('m-filters-btn');
    var sbtn = document.getElementById('m-search-btn');
    var mast = document.querySelector('.masthead');
    var strip = view.querySelector('.phone-strip');
    var homes = [];
    var built = false;
    var sheetOpen = false;
    var lastFocus = null;

    function remember(el) {
      if (!el) return;
      if (homes.some(function (hItem) { return hItem.el === el; })) return;
      homes.push({ el: el, parent: el.parentNode, next: el.nextSibling });
    }
    function restoreAll() {
      homes.forEach(function (hItem) {
        if (hItem.parent) hItem.parent.insertBefore(hItem.el, hItem.next);
      });
      var j = view.querySelector('.just-box.m-just-moved');
      if (j) j.classList.remove('m-just-moved');
    }
    function makeChip(cls, label, count) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pchip ' + cls;
      b.innerHTML = '<span class="pchip-label"></span><span class="pchip-count"></span>';
      b.querySelector('.pchip-label').textContent = label;
      b.querySelector('.pchip-count').textContent = count;
      return b;
    }

    function prepSheet() {
      var cz = view.querySelector('.command-zone');
      if (!cz || cz.dataset.sheetPrepped) return;
      cz.dataset.sheetPrepped = '1';
      var disc = cz.querySelector('.filter-disclosure');
      var head = document.createElement('div');
      head.className = 'sheet-head';
      head.innerHTML = '<h2 id="' + view.id + '-sheet-title">Filters</h2><button type="button" class="sheet-close" aria-label="Close filters"><span aria-hidden="true">✕</span> Close</button>';
      disc.insertBefore(head, disc.firstChild);

      var panel = cz.querySelector('.filter-panel');
      var fb = panel.querySelector('.filter-bar');
      var s1 = document.createElement('p'); s1.className = 'sheet-sec'; s1.textContent = 'Filter by';
      fb.parentNode.insertBefore(s1, fb);

      var dr = panel.querySelector('.dates-row');
      var s2 = document.createElement('p'); s2.className = 'sheet-sec'; s2.textContent = 'Custom dates';
      if (dr) dr.parentNode.insertBefore(s2, dr);

      var chips = view.querySelector('.cs-block') || view.querySelector('.chip-strip-wrap');
      if (chips) {
        remember(chips);
        var s3 = document.createElement('p'); s3.className = 'sheet-sec sheet-sec-chips';
        s3.textContent = page === 'sports' ? 'Teams' : (page === 'seasonal' ? 'Types' : 'Genres');
        panel.appendChild(s3);
        panel.appendChild(chips);
      }

      var note = cz.querySelector('.view-note');
      if (note) { remember(note); panel.appendChild(note); }

      var foot = document.createElement('div');
      foot.className = 'sheet-foot';
      foot.innerHTML = '<button type="button" class="btn-quiet sheet-clear">Clear all</button><button type="button" class="btn-primary sheet-done">Show results</button>';
      panel.appendChild(foot);
      foot.querySelector('.sheet-clear').addEventListener('click', function () {
        if (clearBtn) clearBtn.click();
      });
      foot.querySelector('.sheet-done').addEventListener('click', function () { closeSheet(); });
      head.querySelector('.sheet-close').addEventListener('click', function () { closeSheet(); });
    }

    function rovingSwipe() {
      var group = view.querySelector('.phone-swipe');
      if (!group) return;
      function getItems() {
        return Array.prototype.slice.call(group.querySelectorAll('.pchip, .tile')).filter(function (el) {
          return !el.hidden;
        });
      }
      function setActive(el, items) {
        items.forEach(function (b) { b.tabIndex = b === el ? 0 : -1; });
      }
      var items = getItems();
      if (items.length >= 2) {
        var cur = items.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; })[0] || items[0];
        setActive(cur, items);
      }
      if (group.dataset.rov) return;
      group.dataset.rov = '1';
      group.addEventListener('focusin', function (e) {
        var its = getItems();
        if (its.indexOf(e.target) !== -1) {
          setActive(e.target, its);
          e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      });
      group.addEventListener('keydown', function (e) {
        var its = getItems();
        var i = its.indexOf(document.activeElement);
        if (i === -1 || its.length < 2) return;
        var n = null;
        if (e.key === 'ArrowRight') n = its[(i + 1) % its.length];
        if (e.key === 'ArrowLeft') n = its[(i - 1 + its.length) % its.length];
        if (e.key === 'Home') n = its[0];
        if (e.key === 'End') n = its[its.length - 1];
        if (n) { e.preventDefault(); setActive(n, its); n.focus(); }
      });
    }

    function buildPhone() {
      if (!strip) return;
      var swipe = strip.querySelector('.phone-swipe');
      var board = view.querySelector('.tile-board');
      var just = view.querySelector('.just-box');
      var chips = view.querySelector('.cs-block') || view.querySelector('.chip-strip-wrap');
      var panel = view.querySelector('.filter-panel');
      var note = view.querySelector('.view-note');

      if (built) {
        if (swipe && board && board.parentNode !== swipe) {
          var lat = swipe.querySelector('.pchip-later');
          swipe.insertBefore(board, lat || null);
        }
        if (just && just.previousSibling !== strip) {
          strip.parentNode.insertBefore(just, strip.nextSibling);
          just.classList.add('m-just-moved');
        }
        if (panel && chips && chips.parentNode !== panel) {
          var anchor = (note && note.parentNode === panel) ? note : panel.querySelector('.sheet-foot');
          panel.insertBefore(chips, anchor || null);
        }
        if (panel && note && note.parentNode !== panel) {
          var foot2 = panel.querySelector('.sheet-foot');
          panel.insertBefore(note, foot2 || null);
        }
        rovingSwipe();
        return;
      }

      if (!swipe) {
        swipe = document.createElement('div');
        swipe.className = 'phone-swipe';
        swipe.setAttribute('role', 'group');
        swipe.setAttribute('aria-label', 'Plan by when');
        strip.appendChild(swipe);
      }

      // Order: This Week · tiles (Today · This weekend · Next week · months · beyond) · Later · Just Announced
      {
        var c1 = String(D.weekCounts.this || 0);
        var b1 = makeChip('pchip-this', 'This Week', c1);
        b1.dataset.week = 'this';
        b1.hidden = !D.weekCounts.this;
        b1.addEventListener('click', function () { selectWeek('this'); });
        swipe.appendChild(b1);
      }
      if (board) {
        remember(board);
        swipe.appendChild(board);
      }
      if (page !== 'seasonal' || D.weekCounts.later) {
        var c2 = String(D.weekCounts.later || 0);
        var b2 = makeChip('pchip-later', 'Later', c2);
        b2.dataset.week = 'later';
        b2.hidden = !D.weekCounts.later;
        b2.addEventListener('click', function () { selectWeek('later'); });
        swipe.appendChild(b2);
      }
      if (just) {
        var jc = (just.querySelector('.just-count') || {}).textContent || '';
        var n = (jc.match(/\d+/) || [''])[0];
        var jb = document.createElement('button');
        jb.type = 'button';
        jb.className = 'pchip pchip-just ja-chip-a';
        jb.innerHTML = JA_SPARK_SVG + '<span class="pchip-label">Just Announced</span><span class="pchip-count ja-badge"></span>';
        jb.querySelector('.pchip-count').textContent = n;
        jb.setAttribute('aria-expanded', String(just.open));
        jb.addEventListener('click', function () {
          just.open = !just.open;
          jb.setAttribute('aria-expanded', String(just.open));
          if (just.open) just.scrollIntoView({ block: 'nearest' });
        });
        swipe.appendChild(jb);
        remember(just);
        strip.parentNode.insertBefore(just, strip.nextSibling);
        just.classList.add('m-just-moved');
      }

      prepSheet();
      rovingSwipe();
      built = true;
    }

    function activeFilters() {
      var out = [];
      view.querySelectorAll('.filter-panel select').forEach(function (sel) {
        if (!sel.value) return;
        var lab = view.querySelector('label[for="' + sel.id + '"]');
        var name = lab ? lab.textContent.replace(':', '').trim() : '';
        var opt = sel.options[sel.selectedIndex];
        out.push((name ? name + ': ' : '') + (opt ? opt.textContent.trim() : sel.value));
      });
      if (newChk && newChk.checked) out.push('New only');
      var tileOn = view.querySelector('.tile[aria-pressed="true"]');
      if (V.range && !tileOn) {
        var dtxt = V.range.from === V.range.to
          ? 'on ' + fmtShort(V.range.from)
          : (V.range.to >= '2099-01-01'
            ? 'from ' + fmtShort(V.range.from) + ' on'
            : 'from ' + fmtShort(V.range.from) + ' – ' + fmtShort(V.range.to));
        out.push('Dates: ' + dtxt);
      }
      return out;
    }

    function syncProxyAndBadge(counts) {
      var tileOn = view.querySelector('.tile[aria-pressed="true"]');
      var b1 = view.querySelector('.pchip-this');
      var b2 = view.querySelector('.pchip-later');
      [[b1, 'this'], [b2, 'later']].forEach(function (pair) {
        var b = pair[0], w = pair[1];
        if (!b) return;
        var cnt = counts ? (counts[w] || 0) : (D.weekCounts[w] || 0);
        b.hidden = cnt === 0 && V.active !== w;
        if (counts) b.querySelector('.pchip-count').textContent = String(cnt);
        b.setAttribute('aria-pressed', String(!V.range && V.active === w && !tileOn));
      });

      var list = activeFilters();
      var row = view.querySelector('.applied-row');
      if (row) {
        row.innerHTML = '';
        if (list.length) {
          var l = document.createElement('span'); l.className = 'applied-label'; l.textContent = 'Filters on:';
          row.appendChild(l);
          list.forEach(function (txt) {
            var c = document.createElement('span'); c.className = 'applied-chip'; c.textContent = txt;
            row.appendChild(c);
          });
        }
        row.hidden = !list.length || !mqPhone.matches;
      }
      if (fbtn) {
        var badge = fbtn.querySelector('.m-badge');
        if (badge) {
          badge.textContent = list.length ? String(list.length) : '';
          badge.hidden = !list.length;
        }
        fbtn.setAttribute('aria-label', list.length ? 'Filters, ' + list.length + ' on' : 'Filters');
      }
    }

    function openSheet() {
      if (!mqPhone.matches) return;
      prepSheet();
      sheetOpen = true;
      lastFocus = fbtn;
      var cz = view.querySelector('.command-zone');
      if (cz) {
        cz.setAttribute('role', 'dialog');
        cz.setAttribute('aria-modal', 'true');
        cz.setAttribute('aria-labelledby', view.id + '-sheet-title');
        cz.classList.add('m-sheet');
      }
      syncChipScroll();
      document.documentElement.style.overflow = 'hidden';
      if (fbtn) fbtn.setAttribute('aria-expanded', 'true');
      var c = view.querySelector('.sheet-close');
      if (c) c.focus();
    }

    function closeSheet(silent) {
      if (!sheetOpen) return;
      sheetOpen = false;
      var cz = view.querySelector('.command-zone');
      if (cz) {
        cz.classList.remove('m-sheet');
        cz.removeAttribute('role');
        cz.removeAttribute('aria-modal');
        cz.removeAttribute('aria-labelledby');
      }
      document.documentElement.style.overflow = '';
      if (fbtn) fbtn.setAttribute('aria-expanded', 'false');
      if (!silent && lastFocus && lastFocus.focus) lastFocus.focus();
    }

    if (fbtn) fbtn.addEventListener('click', function () { if (sheetOpen) closeSheet(); else openSheet(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sheetOpen) { closeSheet(); return; }
      if (e.key === 'Tab' && sheetOpen) {
        var focusables = Array.prototype.slice.call(
          view.querySelectorAll('.command-zone button, .command-zone select, .command-zone input, .command-zone summary, .command-zone a[href]')
        ).filter(function (x) { return x.getClientRects().length && x.tabIndex >= 0 && !x.disabled; });
        if (!focusables.length) return;
        var first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    document.addEventListener('click', function (e) {
      if (sheetOpen && e.target.classList && e.target.classList.contains('m-sheet')) closeSheet();
    });

    if (sbtn && mast) {
      sbtn.addEventListener('click', function () {
        var open = !mast.classList.contains('m-search-open');
        mast.classList.toggle('m-search-open', open);
        sbtn.setAttribute('aria-expanded', String(open));
        var inp = document.querySelector('#hero-search-slot input[type="search"]');
        if (open && inp) inp.focus();
      });
    }

    function applyPhoneMode() {
      try {
        if (mqPhone.matches) {
          buildPhone();
        } else {
          restoreAll();
          closeSheet(true);
          if (typeof reinitTiles === 'function') reinitTiles();
        }
        syncProxyAndBadge();
        syncChipScroll();
      } finally {
        // The phone move has run, or it threw. Either way the events list may
        // paint now. A head-script timeout is the backup if this never runs.
        document.documentElement.classList.add('grh-laid-out');
      }
    }

    onUpdateHooks.push(function (counts) {
      syncProxyAndBadge(counts);
    });

    if (mqPhone.addEventListener) mqPhone.addEventListener('change', applyPhoneMode);
    else mqPhone.addListener(applyPhoneMode);
    applyPhoneMode();
  })();

  // Initial update & deep-link handling.
  // Canonical link: ?event=<id> (what Share and Facebook posts use; utm_* / fbclid may follow). A bare #<id> keeps working.
  update();

  function cleanId(raw) {
    var s = String(raw == null ? '' : raw);
    try { s = decodeURIComponent(s); } catch (err) { /* keep the raw text; only known ids are opened */ }
    s = s.replace(/^#/, '').trim();
    return s && s.length <= 200 ? s : '';
  }
  function known(id) { return !!id && Object.prototype.hasOwnProperty.call(D.itemsById, id); }
  function deepLinkId() {
    var q = '';
    try { q = new URLSearchParams(location.search).get('event') || ''; } catch (err) { q = ''; }
    var id = cleanId(q);
    if (known(id)) return id;
    id = cleanId(location.hash);
    return known(id) ? id : '';
  }
  // Keeps the address bar on the clean canonical link after the visitor picks a listing (replaceState: no history entry, Back works as usual).
  function syncEventUrl(id) {
    try {
      if (!/^https?:$/.test(location.protocol) || !window.history || !history.replaceState) return;
      var u = new URL(location.href);
      u.searchParams.set('event', id);
      Array.from(u.searchParams.keys()).forEach(function (k) { if (/^utm_/i.test(k) || k === 'fbclid') u.searchParams.delete(k); });
      u.hash = '';
      history.replaceState(history.state, '', u.pathname + u.search);
    } catch (err) { /* address-bar sync is a nicety; never break the page */ }
  }
  window.GRH_UI.deepLinkId = deepLinkId;
  window.GRH_UI.syncEventUrl = syncEventUrl;

  function handleDeepLink(fromHash) {
    var id;
    if (fromHash) { id = cleanId(location.hash); if (!known(id)) return; } else id = deepLinkId();
    if (id) openId(id, { instant: !fromHash, sheet: !fromHash });
  }
  // grh-split.js loads after this file: wait until every script has wired up, then open the linked listing.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { handleDeepLink(false); });
  else handleDeepLink(false);
  window.addEventListener('hashchange', function () { handleDeepLink(true); });
})();
