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
  var view = document.querySelector('.view');
  if (!view) return;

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
    ], item.ticket.href && item.ticket.href !== '#' ? ['URL:' + item.ticket.href] : [], [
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

  // ---- Marks sync helper ----
  function markState(id) {
    return window.Marks ? Marks.state(id) : '';
  }
  function markLabel(kind, on) {
    return kind === 'going'
      ? (on ? '★ Going' : "☆ I'm going")
      : (on ? '♥ Interested' : '♡ Interested');
  }
  function syncPickUI(id) {
    var cur = markState(id);
    document.querySelectorAll('button[data-pick][data-id="' + id + '"]').forEach(function (btn) {
      var kind = btn.dataset.pick;
      var on = cur === kind;
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('on', on);
      btn.textContent = markLabel(kind, on);
    });
    document.querySelectorAll('.show-item[data-id="' + id + '"]').forEach(function (item) {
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

  // ---- Lazy More menu + Playbill Liner Note ----
  function fillMenu(pop) {
    if (pop.dataset.filled) return;
    var item = D.itemsById[pop.dataset.itemId];
    if (!item) return;
    var a = esc(item.aname);
    var id = esc(item.id);
    var lid = esc(pop.dataset.liner);
    var detLabel = esc(pop.dataset.detailLabel || 'Show details');
    var cur = markState(item.id);
    var isNote = item.kind === 'note';
    var html = '';

    if (lid) {
      html += '<button type="button" class="menu-item" data-toggle-liner="' + lid + '" aria-label="' + detLabel + ' for ' + a + '">' + detLabel + '</button><div class="menu-divider"></div>';
    }
    if (!isNote) {
      html += '<button type="button" class="menu-item b going' + (cur === 'going' ? ' on' : '') + '" data-pick="going" data-show="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-pressed="' + String(cur === 'going') + '" aria-label="Mark ' + a + ' as Going">' + markLabel('going', cur === 'going') + '</button>' +
        '<button type="button" class="menu-item b interested' + (cur === 'interested' ? ' on' : '') + '" data-pick="interested" data-show="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-pressed="' + String(cur === 'interested') + '" aria-label="Mark ' + a + ' as Interested">' + markLabel('interested', cur === 'interested') + '</button>';
    }
    html += '<button type="button" class="menu-item b share" data-share="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-label="Share ' + a + '">Share</button>';
    if (!isNote) {
      html += '<div class="menu-divider"></div>' +
        '<button type="button" class="menu-item b ics" data-ics="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-label="Add ' + a + ' to Apple Calendar">Add to Apple Calendar</button>' +
        '<a class="menu-item b gcal" data-gcal="' + id + '" data-id="' + id + '" data-title="' + a + '" href="' + esc(googleCalHref(item, cur)) + '" target="_blank" rel="noopener" aria-label="Add ' + a + ' to Google Calendar">Add to Google Calendar</a>';
    }
    if (item.venue) {
      html += '<div class="menu-divider"></div>' +
        '<a class="menu-item" href="' + esc(mapGoogle(item.venue)) + '" target="_blank" rel="noopener" aria-label="Map (Google) for ' + esc(item.venue) + ' (' + a + ')">Maps (Google)</a>' +
        '<a class="menu-item" href="' + esc(mapApple(item.venue)) + '" target="_blank" rel="noopener" aria-label="Map (Apple) for ' + esc(item.venue) + ' (' + a + ')">Maps (Apple)</a>';
    }
    pop.innerHTML = html;
    pop.dataset.filled = '1';
  }

  function fillLiner(note) {
    if (note.dataset.filled) return;
    var item = D.itemsById[note.dataset.itemId];
    if (!item) return;
    var a = esc(item.aname);
    var t = esc(item.title);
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
        '<a class="btn-quiet" href="' + esc(mapGoogle(item.venue)) + '" target="_blank" rel="noopener" aria-label="Map (Google) for ' + esc(item.venue) + ' (' + a + ')">Maps (Google)</a>' +
        '<a class="btn-quiet" href="' + esc(mapApple(item.venue)) + '" target="_blank" rel="noopener" aria-label="Map (Apple) for ' + esc(item.venue) + ' (' + a + ')">Maps (Apple)</a>' +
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
    var acts = '<a class="btn-primary primary" href="' + esc(item.ticket.href) + '" target="_blank" rel="' + relAttr + '" data-title="' + a + '" aria-label="' + tl + ' for ' + a + ' (detail)">' + tl + '</a>';
    if (!isNote) {
      acts += '<button type="button" class="btn-going b going' + (cur === 'going' ? ' on' : '') + '" data-pick="going" data-show="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-pressed="' + String(cur === 'going') + '" aria-label="Mark ' + a + ' as Going (detail)">' + markLabel('going', cur === 'going') + '</button>' +
        '<button type="button" class="btn-interested b interested' + (cur === 'interested' ? ' on' : '') + '" data-pick="interested" data-show="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-pressed="' + String(cur === 'interested') + '" aria-label="Mark ' + a + ' as Interested (detail)">' + markLabel('interested', cur === 'interested') + '</button>';
    }
    acts += '<button type="button" class="btn-quiet b share" data-share="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-label="Share ' + a + ' (detail)">Share</button>';
    if (!isNote) {
      acts += '<button type="button" class="btn-quiet b ics" data-ics="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-label="Add ' + a + ' to Apple Calendar (detail)">Add to Apple Calendar</button>' +
        '<a class="btn-quiet b gcal" data-gcal="' + id + '" data-id="' + id + '" data-title="' + a + '" href="' + esc(googleCalHref(item, cur)) + '" target="_blank" rel="noopener" aria-label="Add ' + a + ' to Google Calendar (detail)">Add to Google Calendar</a>';
    }
    acts += D.ftcHTML(item.ticket, 'liner-ftc');

    note.innerHTML =
      '<div class="liner-top"><span class="liner-eyebrow">Playbill Liner Note</span>' +
        '<button type="button" class="btn-quiet" data-close-liner="' + esc(note.id) + '" aria-label="Back to list from ' + a + ' details">← Back to list</button></div>' +
      '<div class="liner-header"><h3 class="liner-title">' + t + '</h3>' + tags + '</div>' +
      '<div class="liner-facts">' + facts + placeHTML + '</div>' +
      (item.noteText ? '<p class="liner-note-text">' + esc(item.noteText) + '</p>' : '') +
      (bios ? '<div class="liner-bio">' + bios + '</div>' : '') +
      '<div class="liner-actions">' + acts + '</div>';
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
  var filterEmpty = view.querySelector('[data-filter-empty]');
  var tabs = Array.prototype.slice.call(view.querySelectorAll('.time-tab'));
  var panels = Array.prototype.slice.call(view.querySelectorAll('.week-panel'));
  var rFrom = view.querySelector('#r-from');
  var rTo = view.querySelector('#r-to');
  var rangeChips = Array.prototype.slice.call(view.querySelectorAll('[data-range-from]'));
  var goBtn = view.querySelector('[data-range-go]');
  var backBtn = view.querySelector('[data-range-back]');
  var activeBadge = view.querySelector('[data-filter-active]');
  var batches = Array.prototype.slice.call(view.querySelectorAll('[data-batch]'));
  var quickTiles = Array.prototype.slice.call(view.querySelectorAll('[data-quick-from]'));
  var weekTiles = Array.prototype.slice.call(view.querySelectorAll('[data-tile-week]'));
  var gchips = Array.prototype.slice.call(view.querySelectorAll('.gchip'));
  var chipTarget = page === 'concerts' ? genre : f1;
  var datesPop = view.querySelector('.dates-pop');
  var datesBtn = view.querySelector('.dates-pop-btn');

  batches.forEach(function (b) { b._revealed = 0; b._expanded = false; });

  // Cache normalized search strings on each row
  var allRows = Array.prototype.slice.call(view.querySelectorAll('.show-item'));
  allRows.forEach(function (el) { el._normSearch = norm(el.dataset.search || ''); });

  function anyFilterOn() {
    return Boolean(
      (q && q.value.trim()) ||
      (f1 && f1.value) ||
      (genre && genre.value) ||
      (mine && mine.value) ||
      (newChk && newChk.checked)
    );
  }

  function matchesBase(el, toks) {
    if (toks.length) {
      var blob = el._normSearch || '';
      for (var i = 0; i < toks.length; i++) {
        if (blob.indexOf(toks[i]) === -1) return false;
      }
    }
    if (f1 && f1.value) {
      var key = f1.dataset.filter;
      if (el.dataset[key] !== f1.value) return false;
    }
    if (genre && genre.value) {
      var g = genre.value;
      var eg = el.dataset.genre || '';
      if (eg !== g && !((g === 'Classical' || g === 'Orchestral') && (eg === 'Classical' || eg === 'Orchestral'))) {
        return false;
      }
    }
    if (newChk && newChk.checked && el.dataset.new !== 'true') return false;
    if (mine && mine.value) {
      if (window.Marks) {
        if (!Marks.match(el.dataset.id, mine.value)) return false;
      } else {
        return false;
      }
    }
    return true;
  }

  function matchesRange(el, rg) {
    if (!rg) return true;
    if (el.dataset.kind === 'note') return false; // off-season notes have no date
    var start = el.dataset.date || el.dataset.sort || '';
    var end = el.dataset.end || start;
    if (!start) return false;
    return start <= rg.to && end >= rg.from;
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
    var counts = { this: 0, next: 0, later: 0 };
    var rangeTotal = 0;

    allRows.forEach(function (el) {
      var okBase = matchesBase(el, toks);
      var ok = okBase && matchesRange(el, V.range);
      el.hidden = !ok;
      var panel = el.closest('.week-panel');
      var pw = panel ? panel.dataset.weekPanel : '';
      if (page === 'seasonal') {
        if (okBase && (pw === 'this' || pw === 'next' || pw === 'later')) counts[pw]++;
        if (ok && pw === 'all') rangeTotal++;
      } else {
        if (okBase && (pw === 'this' || pw === 'next' || pw === 'later')) counts[pw]++;
        if (ok) rangeTotal++;
      }
    });

    var filtered = anyFilterOn() || Boolean(V.range);
    batches.forEach(function (b) {
      var chunks = Array.prototype.slice.call(b.querySelectorAll('.batch-chunk'));
      var shownThrough = 0;
      chunks.forEach(function (ch, i) {
        var show = b._expanded || filtered || i < b._revealed;
        ch.hidden = !show;
        if (show) shownThrough = parseInt(ch.dataset.through, 10) || 0;
      });
      var allOut = b._revealed >= chunks.length;
      b.hidden = !(b._revealed > 0 || b._expanded || filtered);
      var panel = b.closest('.week-panel');
      var row = panel && panel.querySelector('.show-more-row');
      var btn = panel && panel.querySelector('[data-show-more]');
      if (row) row.hidden = allOut || b._expanded || filtered || Boolean(V.range) || V.active !== panel.dataset.weekPanel;
      var meta = btn && btn.querySelector('.show-more-meta');
      if (meta && !btn.dataset.baseShown) {
        var m = meta.textContent.match(/\((\d+) of/);
        btn.dataset.baseShown = m ? m[1] : '';
      }
      var shownN = shownThrough || (btn && parseInt(btn.dataset.baseShown, 10)) || 0;
      if (meta && shownN) meta.textContent = '(' + shownN + ' of ' + btn.dataset.total + ' shown)';
    });

    // Day/season group visibility and counts
    view.querySelectorAll('.day-group').forEach(function (dg) {
      var vis = dg.querySelectorAll('.show-item:not([hidden])').length;
      var inBatch = Boolean(dg.closest('[data-batch]'));
      var ch = dg.closest('.batch-chunk');
      var hiddenByBatch = inBatch && ch && ch.hidden && !filtered;
      dg.hidden = vis === 0 || hiddenByBatch;
      var c = dg.querySelector('.day-count');
      if (c) {
        var n = c.dataset.noun || V.noun1;
        c.textContent = vis + ' ' + (vis === 1 ? n : n + 's');
      }
    });

    // Week tabs: update counts, hide zero tabs (unless currently active under filters)
    tabs.forEach(function (tab) {
      var w = tab.dataset.week;
      var cnt = counts[w] || 0;
      var badge = tab.querySelector('.tab-count');
      if (badge) badge.textContent = String(cnt);
      tab.setAttribute('aria-pressed', String(!V.range && w === V.active));
      tab.hidden = cnt === 0 && (w !== V.active || !filtered);
    });

    // Week panels
    panels.forEach(function (pn) {
      if (V.range) {
        pn.hidden = page === 'seasonal' ? pn.dataset.weekPanel !== 'all' : false;
      } else {
        pn.hidden = pn.dataset.weekPanel !== V.active;
      }
    });

    var anyF = anyFilterOn();
    var activeCount = V.range ? rangeTotal : (counts[V.active] || 0);
    if (filterEmpty) filterEmpty.hidden = !((anyF || V.range) && activeCount === 0);

    var labels = { this: 'This Week', next: 'Next Week', later: 'Later' };
    if (resultCount) {
      if (V.range) {
        resultCount.textContent = 'Showing ' + rangeTotal + ' ' + (rangeTotal === 1 ? V.noun1 : V.noun) +
          (V.range.from === V.range.to
            ? ' on ' + fmtShort(V.range.from)
            : (V.range.to >= '2099-01-01'
              ? ' from ' + fmtShort(V.range.from) + ' on'
              : ' from ' + fmtShort(V.range.from) + ' to ' + fmtShort(V.range.to)));
      } else {
        resultCount.textContent = 'Showing ' + activeCount + ' ' + (activeCount === 1 ? V.noun1 : V.noun) + ' · ' + labels[V.active];
      }
    }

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

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      V.range = null;
      V.active = tab.dataset.week;
      if (rFrom && rFrom.defaultValue) rFrom.value = rFrom.defaultValue;
      if (rTo && rTo.defaultValue) rTo.value = rTo.defaultValue;
      rangeChips.forEach(function (c) { c.setAttribute('aria-pressed', 'false'); });
      update();
    });
  });

  [q, f1, genre, mine, newChk].forEach(function (el) {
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

  weekTiles.forEach(function (tile) {
    tile.addEventListener('click', function () {
      var tab = view.querySelector('.time-tab[data-week="' + tile.dataset.tileWeek + '"]');
      if (tab) tab.click();
    });
  });

  view.querySelectorAll('[data-show-more]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var panel = btn.closest('.week-panel');
      var b = panel && panel.querySelector('[data-batch]');
      if (!b) return;
      var chunks = Array.prototype.slice.call(b.querySelectorAll('.batch-chunk'));
      var next = chunks[b._revealed];
      if (next) b._revealed++;
      update();
      var first = next && next.querySelector('.show-item .show-title-btn');
      if (first) first.focus({ preventScroll: true });
    });
  });

  // ---- Liner toggle, Marks, Share, ICS, GCal, Just Announced jump ----
  function toggleLiner(linerId, forceOpen) {
    var note = document.getElementById(linerId);
    if (!note) return;
    fillLiner(note);
    var item = note.closest('.show-item');
    var titleBtn = item ? item.querySelector('.show-title-btn') : null;
    var open = typeof forceOpen === 'boolean' ? forceOpen : note.hidden;
    note.hidden = !open;
    if (titleBtn) {
      titleBtn.setAttribute('aria-expanded', String(open));
      if (!open) titleBtn.focus({ preventScroll: true });
    }
    if (open) note.scrollIntoView({ block: 'nearest' });
  }

  // Deep-link / profile pick / Just Announced opener (exposes GRPane.openId for profiles.js)
  function openId(id) {
    if (!id) return false;
    var row = view.querySelector('.show-item[data-id="' + id + '"]');
    if (!row) return false;
    var panel = row.closest('.week-panel');
    var pw = panel ? panel.dataset.weekPanel : '';
    if (V.range) {
      V.range = null;
      if (rFrom && rFrom.defaultValue) rFrom.value = rFrom.defaultValue;
      if (rTo && rTo.defaultValue) rTo.value = rTo.defaultValue;
    }
    if (pw && pw !== 'all' && pw !== V.active) {
      V.active = pw;
    }
    // If row is hidden by active filters, clear filters so the requested listing is reachable
    if (row.hidden && anyFilterOn() && clearBtn) clearBtn.click();
    // If inside a collapsed Show more batch, expand up to its chunk
    var chunk = row.closest('.batch-chunk');
    if (chunk) {
      var b = chunk.closest('[data-batch]');
      if (b) {
        var chunks = Array.prototype.slice.call(b.querySelectorAll('.batch-chunk'));
        var idx = chunks.indexOf(chunk);
        if (idx >= b._revealed) b._revealed = idx + 1;
      }
    }
    update();
    // Re-query visible copy on seasonal
    var targetRow = view.querySelector('.week-panel:not([hidden]) .show-item[data-id="' + id + '"]') || row;
    var lid = targetRow.dataset.liner;
    if (lid) toggleLiner(lid, true);
    var rm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    targetRow.scrollIntoView({ behavior: rm ? 'auto' : 'smooth', block: 'start' });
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

    var toggleBtn = t.closest('[data-toggle-liner]');
    if (toggleBtn) {
      var menu = toggleBtn.closest('details');
      if (menu) menu.open = false;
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
      var openMenu = shareBtn.closest('details');
      if (openMenu) openMenu.open = false;
      var sid = shareBtn.dataset.share;
      var item = D.itemsById[sid];
      var url = D.siteUrl + '#' + sid;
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
      var menuIcs = icsBtn.closest('details');
      if (menuIcs) menuIcs.open = false;
      var it = D.itemsById[icsBtn.dataset.ics];
      if (it) downloadIcs(it);
      return;
    }
  });

  // Lazy-fill More popover & keep only one open at a time
  document.addEventListener('toggle', function (e) {
    var det = e.target;
    if (!det || !det.matches || !det.matches('.more-menu') || !det.open) return;
    var pop = det.querySelector('[data-lazy-menu]');
    if (pop) fillMenu(pop);
    document.querySelectorAll('.more-menu[open]').forEach(function (other) {
      if (other !== det) other.open = false;
    });
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('.more-menu[open]').forEach(function (det) { det.open = false; });
      if (datesPop && datesPop.open && !window.matchMedia('(max-width: 600px)').matches) {
        datesPop.open = false;
        if (datesBtn) datesBtn.focus();
      }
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
  var reinitTabs = makeRoving(view.querySelector('.time-tabs'), '.time-tab');
  makeRoving(view.querySelector('.chip-strip'), '.gchip');
  var reinitTiles = makeRoving(view.querySelector('.tile-grid'), '.tile', function () { return !mqPhone.matches; });

  // Desktop one-line filter row roving tabindex
  (function () {
    var group = view.querySelector('.command-zone > .filter-disclosure > .filter-panel');
    if (!group) return;
    function getItems() {
      return Array.prototype.slice.call(group.querySelectorAll('select, input, button, summary')).filter(function (el) {
        return !el.closest('.dates-pop-panel') && !el.closest('.sheet-foot') && !el.closest('.chip-strip-wrap');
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
      head.innerHTML = '<h2 id="' + view.id + '-sheet-title">Filters</h2><button type="button" class="sheet-close" aria-label="Close filters">✕ Close</button>';
      disc.insertBefore(head, disc.firstChild);

      var panel = cz.querySelector('.filter-panel');
      var fb = panel.querySelector('.filter-bar');
      var s1 = document.createElement('p'); s1.className = 'sheet-sec'; s1.textContent = 'Filter by';
      fb.parentNode.insertBefore(s1, fb);

      var dr = panel.querySelector('.dates-row');
      var s2 = document.createElement('p'); s2.className = 'sheet-sec'; s2.textContent = 'Custom dates';
      if (dr) dr.parentNode.insertBefore(s2, dr);

      var chips = view.querySelector('.chip-strip-wrap');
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
      var chips = view.querySelector('.chip-strip-wrap');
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
          var foot = panel.querySelector('.sheet-foot');
          panel.insertBefore(chips, foot || null);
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

      var tThis = view.querySelector('.time-tab[data-week="this"]');
      var tLater = view.querySelector('.time-tab[data-week="later"]');

      // Order: This Week · tiles (Today · This weekend · Next week · months · beyond) · Later · Just Announced
      if (tThis) {
        var c1 = (tThis.querySelector('.tab-count') || {}).textContent || '0';
        var b1 = makeChip('pchip-this', 'This Week', c1);
        b1.hidden = tThis.hidden;
        b1.addEventListener('click', function () { tThis.click(); });
        swipe.appendChild(b1);
      }
      if (board) {
        remember(board);
        swipe.appendChild(board);
      }
      if (tLater) {
        var c2 = (tLater.querySelector('.tab-count') || {}).textContent || '0';
        var b2 = makeChip('pchip-later', 'Later', c2);
        b2.hidden = tLater.hidden;
        b2.addEventListener('click', function () { tLater.click(); });
        swipe.appendChild(b2);
      }
      if (just) {
        var jc = (just.querySelector('.just-count') || {}).textContent || '';
        var n = (jc.match(/\d+/) || [''])[0];
        var jb = makeChip('pchip-just', '🆕 Just Announced', n);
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
      var tThis = view.querySelector('.time-tab[data-week="this"]');
      var tLater = view.querySelector('.time-tab[data-week="later"]');
      var b1 = view.querySelector('.pchip-this');
      var b2 = view.querySelector('.pchip-later');
      if (b1 && tThis) {
        b1.hidden = tThis.hidden;
        if (counts) b1.querySelector('.pchip-count').textContent = String(counts.this || 0);
        b1.setAttribute('aria-pressed', String(tThis.getAttribute('aria-pressed') === 'true' && !tileOn));
      }
      if (b2 && tLater) {
        b2.hidden = tLater.hidden;
        if (counts) b2.querySelector('.pchip-count').textContent = String(counts.later || 0);
        b2.setAttribute('aria-pressed', String(tLater.getAttribute('aria-pressed') === 'true' && !tileOn));
      }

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
      if (mqPhone.matches) {
        buildPhone();
      } else {
        restoreAll();
        closeSheet(true);
        if (typeof reinitTiles === 'function') reinitTiles();
      }
      syncProxyAndBadge();
    }

    onUpdateHooks.push(function (counts) {
      syncProxyAndBadge(counts);
      if (typeof reinitTabs === 'function') reinitTabs();
    });

    if (mqPhone.addEventListener) mqPhone.addEventListener('change', applyPhoneMode);
    else mqPhone.addListener(applyPhoneMode);
    applyPhoneMode();
  })();

  // Initial update & hash deep-link handling
  update();

  function handleHash() {
    var raw = (location.hash || '').replace(/^#/, '');
    if (raw && /^(show|game|ev|note)-/.test(raw)) openId(raw);
  }
  handleHash();
  window.addEventListener('hashchange', handleHash);
})();
