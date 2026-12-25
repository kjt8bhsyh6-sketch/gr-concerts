// GRH redesign v1.3 — runtime DOM builder for index.html, sports.html, seasonal.html.
// Reads CONCERTS/BIOS, TEAMS/GAMES/SEASON_NOTES/SPORTS_BIOS, SEASONAL, SUMMARIES, VENUES, CONFIG, GRICS, Marks, SPONSORS.
// Builds the v1.3 DOM before grh-ui.js attaches interactions.
(function () {
  'use strict';

  var page = (document.body && document.body.dataset && document.body.dataset.page) || 'concerts';
  if (page !== 'concerts' && page !== 'sports' && page !== 'seasonal') return;

  var C = (typeof CONFIG !== 'undefined' && CONFIG) || {};
  var NEW_DAYS = C.NEW_DAYS || 7;
  var JUST_MAX = C.JUST_ANNOUNCED_MAX || 8;
  var SITE_BASE = (C.SITE_URL || location.href.split(/[?#]/)[0].replace(/[^/]*$/, '')).replace(/\/?$/, '/');
  var PAGE_URL = page === 'concerts' ? SITE_BASE : SITE_BASE + page + '.html';
  // Canonical direct link to one listing (Share button, Facebook posts): ?event=<id> on the clean page URL. UTM / fbclid params may follow it.
  function eventUrl(id) { return (page === 'concerts' ? SITE_BASE : SITE_BASE + page) + '?event=' + encodeURIComponent(id); }

  // Preserve ?v= cache-bust stamp from grh.css link if present
  var VER = '';
  (function () {
    var link = document.querySelector('link[rel="stylesheet"][href*="grh.css"]');
    var m = link && /\?v=([^&"']+)/.exec(link.getAttribute('href') || '');
    if (m) VER = '?v=' + m[1];
  })();

  // ---- escaping & URL security ----
  function h(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  // http(s) only, and no whitespace or control characters (a CR/LF in a URL could inject lines into an .ics file).
  var URL_OK = /^https?:\/\/[^\s\u0000-\u001f\u007f]+$/i;
  function safeUrl(u) {
    var s = String(u == null ? '' : u).trim();
    return URL_OK.test(s) ? s : '#';
  }
  function safeSource(u) {
    var s = String(u == null ? '' : u).trim();
    return URL_OK.test(s) ? s : '';
  }
  function sanitizeList(arr) {
    if (!arr || !arr.forEach) return;
    arr.forEach(function (x) {
      if (!x) return;
      ['link', 'affiliate'].forEach(function (k) {
        if (x[k] && safeUrl(x[k]) === '#') x[k] = '#';
      });
    });
  }
  if (typeof CONCERTS !== 'undefined') sanitizeList(CONCERTS);
  if (typeof GAMES !== 'undefined') sanitizeList(GAMES);
  if (typeof SEASON_NOTES !== 'undefined') sanitizeList(SEASON_NOTES);
  if (typeof SEASONAL !== 'undefined') sanitizeList(SEASONAL);

  // ---- Date helpers (America/Detroit, UTC-safe YYYY-MM-DD math) ----
  var qs = new URLSearchParams(location.search);
  var qt = qs.get('today');
  var today = /^\d{4}-\d{2}-\d{2}$/.test(qt || '')
    ? qt
    : new Date().toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });

  // Testing helper (?demo=mix), matches app.js / sports-app.js
  if (qs.get('demo') === 'mix') {
    [
      typeof CONCERTS !== 'undefined' && CONCERTS,
      typeof GAMES !== 'undefined' && GAMES,
      typeof SEASON_NOTES !== 'undefined' && SEASON_NOTES,
      typeof SEASONAL !== 'undefined' && SEASONAL
    ].forEach(function (arr) {
      if (!arr) return;
      arr.forEach(function (x, i) {
        if (i % 3 && x.added) {
          x.added = new Date(Date.parse(x.added) - 30 * 864e5).toISOString().slice(0, 10);
        }
      });
    });
  }

  var MON_S = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MON_L = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var WD_S = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var WD_L = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MON_STR = 'JanFebMarAprMayJunJulAugSepOctNovDec';

  function pad2(n) { return String(n).padStart(2, '0'); }
  function parseYMD(s) {
    var p = String(s).split('-').map(Number);
    return { y: p[0], m: p[1], d: p[2] };
  }
  function addD(d, n) {
    var p = parseYMD(d);
    return new Date(Date.UTC(p.y, p.m - 1, p.d + n)).toISOString().slice(0, 10);
  }
  function addMonths(d, n) {
    var p = parseYMD(d);
    var totalM = (p.m - 1) + n;
    var y = p.y + Math.floor(totalM / 12);
    var m = ((totalM % 12) + 12) % 12 + 1;
    var lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    var day = Math.min(p.d, lastDay);
    return y + '-' + pad2(m) + '-' + pad2(day);
  }
  function monthEnd(y, m) {
    var lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return y + '-' + pad2(m) + '-' + pad2(lastDay);
  }
  function utcDow(d) {
    var p = parseYMD(d);
    return new Date(Date.UTC(p.y, p.m - 1, p.d, 12)).getUTCDay();
  }
  function shortMD(d) {
    var p = parseYMD(d);
    return MON_S[p.m - 1] + ' ' + p.d;
  }
  function fmtShortWd(d) {
    var p = parseYMD(d);
    return WD_S[utcDow(d)] + ', ' + MON_S[p.m - 1] + ' ' + p.d;
  }
  function fmtLongDate(d) {
    var p = parseYMD(d);
    return WD_L[utcDow(d)] + ', ' + MON_L[p.m - 1] + ' ' + p.d + ', ' + p.y;
  }
  function fmtMonthDayYear(d) {
    var p = parseYMD(d);
    return MON_S[p.m - 1] + ' ' + p.d + ', ' + p.y;
  }
  function ago(d) {
    return (Date.parse(today) - Date.parse(d)) / 864e5;
  }
  function isNew(x) {
    return Boolean(x && x.added && ago(x.added) >= 0 && ago(x.added) < NEW_DAYS);
  }

  // Exact port of app.js endOf()
  function endOf(c) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(c.end || '')) return c.end;
    var m = /\b([A-Z][a-z]{2})\s+(\d{1,2})\s*[–-]\s*(?:([A-Z][a-z]{2})\s+)?(\d{1,2})\)\s*$/.exec(c.artist);
    if (!m) return c.date;
    var em = MON_STR.indexOf(m[3] || m[1]) / 3 + 1;
    if (em < 1) return c.date;
    var y = +c.date.slice(0, 4) + (em < +c.date.slice(5, 7) ? 1 : 0);
    var e = y + '-' + pad2(em) + '-' + pad2(m[4]);
    return e > c.date ? e : c.date;
  }

  // Exact port of pane.js weeks() + anchorDate()
  function buildWeeks(t) {
    var dow = (utcDow(t) + 6) % 7; // Monday = 0
    var thisMon = addD(t, -dow);
    var nextMon = addD(thisMon, 7);
    var laterMon = addD(thisMon, 14);
    var ranges = {
      this: [thisMon, addD(nextMon, -1)],
      next: [nextMon, addD(laterMon, -1)],
      later: [laterMon, '9999-12-31']
    };
    function ofDate(date) {
      return date < nextMon ? 'this' : date < laterMon ? 'next' : 'later';
    }
    function overlaps(start, end) {
      var e = end || start;
      return ['this', 'next', 'later'].filter(function (w) {
        return start <= ranges[w][1] && e >= ranges[w][0];
      });
    }
    return { ranges: ranges, ofDate: ofDate, overlaps: overlaps, addD: addD, thisMon: thisMon, nextMon: nextMon, laterMon: laterMon };
  }
  function anchorDate(start, end, windowStart, t) {
    var from = start < windowStart ? windowStart : start;
    if (t >= windowStart && from <= t && (end || start) >= t) return t;
    return from;
  }

  var WEEKS = buildWeeks(today);

  function isClock(t) {
    return /^(\d{1,2}):(\d{2})\s*([AP]M)/i.test(t || '');
  }
  function timeLabel(t) {
    if (!t) return '';
    return t + (isClock(t) ? ' ET' : '');
  }
  function whenLine(date, time, end) {
    var s = fmtLongDate(date);
    if (end && end > date) s += ' – ' + fmtLongDate(end);
    if (time) s += ' · ' + timeLabel(time);
    return s;
  }

  // ---- Affiliate & GR Symphony rule ----
  function isGRSymphony(title) {
    return /\b(GR|Grand Rapids)\s+Symphony\b/i.test(String(title || ''));
  }
  function ticketInfo(title, link, affiliate) {
    var sym = isGRSymphony(title);
    var aff = !sym && affiliate && safeUrl(affiliate) !== '#' ? safeUrl(affiliate) : '';
    var href = aff || safeUrl(link);
    // ok is false when there is no usable link: the page then shows no Tickets button instead of one that points at '#'.
    return { href: href, affiliate: Boolean(aff), ok: href !== '#' };
  }

  // ---- Summary lookup (SUMMARIES global) ----
  var SUM = (typeof SUMMARIES !== 'undefined' && SUMMARIES) || {};
  function normWords(s) {
    return String(s || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function repeatsTitle(title, summary, isFallback) {
    var nt = normWords(title);
    var ns = normWords(summary);
    if (!ns || nt === ns) return true;
    if (isFallback) {
      if (nt.indexOf(ns) !== -1) return true;
      var words = ns.split(' ').filter(function (w) { return w.length > 1; });
      if (words.length && words.every(function (w) { return nt.indexOf(w) !== -1; })) return true;
    }
    return false;
  }
  // Keys in summaries.js match on a normalized form (case, accents, punctuation, dashes and spacing ignored),
  // so a retitle that only changes those still finds its line. A different wording falls back to the pattern/genre line.
  var SUM_IDX = {};
  function sumGet(group, key) {
    var m = SUM[group];
    if (!m || key == null) return '';
    if (Object.prototype.hasOwnProperty.call(m, key)) return m[key];
    if (!SUM_IDX[group]) {
      SUM_IDX[group] = {};
      Object.keys(m).forEach(function (k) { var nk = normWords(k); if (nk && !SUM_IDX[group][nk]) SUM_IDX[group][nk] = m[k]; });
    }
    return SUM_IDX[group][normWords(key)] || '';
  }
  function lookupSummary(kind, title, genreOrTeam, isSeasonalConcert) {
    var text = '';
    var fallback = false;
    if (kind === 'concert') {
      if (sumGet('concerts', title)) {
        text = sumGet('concerts', title);
      } else {
        fallback = true;
        if (SUM.patterns) {
          for (var i = 0; i < SUM.patterns.length; i++) {
            try {
              if (new RegExp(SUM.patterns[i][0], 'i').test(title)) { text = SUM.patterns[i][1]; break; }
            } catch (e) {}
          }
        }
        if (!text && genreOrTeam && sumGet('genres', genreOrTeam)) {
          text = sumGet('genres', genreOrTeam);
        }
      }
    } else if (kind === 'sport') {
      text = sumGet('teams', genreOrTeam);
    } else if (kind === 'note') {
      text = sumGet('notes', genreOrTeam) || sumGet('teams', genreOrTeam);
    } else if (kind === 'seasonal') {
      if (sumGet('seasonal', title)) {
        text = sumGet('seasonal', title);
      } else if (isSeasonalConcert && sumGet('concerts', title)) {
        text = sumGet('concerts', title);
      } else {
        fallback = true;
        if (SUM.patterns) {
          for (var j = 0; j < SUM.patterns.length; j++) {
            try {
              if (new RegExp(SUM.patterns[j][0], 'i').test(title)) { text = SUM.patterns[j][1]; break; }
            } catch (e) {}
          }
        }
        if (!text && isSeasonalConcert && genreOrTeam && sumGet('genres', genreOrTeam)) {
          text = sumGet('genres', genreOrTeam);
        }
      }
    }
    if (!text || repeatsTitle(title, text, fallback)) return '';
    return text;
  }

  // ---- Seasonal keyword/window classification (exact port of seasonal-app.js) ----
  var SEASON_KW = {
    halloween: /halloween|\bghosts?\b|haunt|spooky|\bboo\b|\btrick\b|\btreat\b|nightmare|zombie|costume|pumpkin|harryween|scream|creepy|fright|(?!between\b)\w+ween\b/i,
    thanksgiving: /thanksgiving|turkey|harvest/i,
    christmas: /christmas|xmas|holiday|santa|christkindl|\blights\b|tree lighting|enlighten|nutcracker|\bnoel\b|\byule|hanukkah|new year/i
  };
  var SEASON_WIN = {
    halloween: function (d) { return d.slice(5) >= '09-01' && d.slice(5) <= '11-02'; },
    thanksgiving: function (d) { return d.slice(5, 7) === '11'; },
    christmas: function (d) { return d.slice(5) >= '11-01' || d.slice(5) <= '02-29'; }
  };
  var SEASON_ORDER = ['christmas', 'thanksgiving', 'halloween', 'other'];
  var SEASON_LABEL = {
    christmas: 'Christmas & Holiday',
    thanksgiving: 'Thanksgiving',
    halloween: 'Halloween',
    other: 'Other Seasonal'
  };
  function classifySeason(text, date) {
    var hits = Object.keys(SEASON_KW).filter(function (k) { return SEASON_KW[k].test(text); });
    if (!hits.length) return null;
    if (date.slice(5, 7) === '10') return 'halloween';
    var order = ['christmas', 'thanksgiving', 'halloween'].filter(function (k) {
      return hits.indexOf(k) !== -1 && SEASON_WIN[k](date);
    });
    return order[0] || 'outside';
  }

  // ---- Page configuration ----
  var CFG = {
    concerts: {
      viewId: 'view-concerts',
      noun: 'shows',
      noun1: 'show',
      heroWord: 'upcoming',
      subtitle: 'Concerts',
      mineLabel: 'My shows:',
      placeholder: 'Artist, venue, concerto…',
      searchHint: 'Searches artists, venues, genres, and artist bios (matches St. = Saint, ignores accents and "the").',
      goLabel: 'Show shows',
      emptyFilterTitle: 'No shows match these filters.',
      emptyFilterSub: 'Try clearing a venue, genre, or "New only" filter to see all listings.',
      subHeading: "Get this week's shows in your inbox",
      subCopy: 'Free weekly note from Grand Rapids Happenings — concerts, comedy, and local events near you. No spam.',
      calHeading: '📅 Every show in your calendar',
      calCopy: 'Subscribe once and new shows appear automatically:',
      calNote: 'Marked shows are saved to your calendar labeled ★ Going or ♥ Interested.',
      icsFile: 'concerts.ics',
      viewNote: '',
      listingsAria: 'Concert listings'
    },
    sports: {
      viewId: 'view-sports',
      noun: 'games',
      noun1: 'game',
      heroWord: 'scheduled',
      subtitle: 'Sports',
      mineLabel: 'My games:',
      placeholder: 'Team, opponent, venue…',
      searchHint: 'Searches teams, opponents, venues, and team bios (matches St. = Saint, ignores accents and "the").',
      goLabel: 'Show games',
      emptyFilterTitle: 'No games match these filters.',
      emptyFilterSub: 'Try clearing a team or "New only" filter to see all games.',
      subHeading: 'Get weekly alerts by email',
      subCopy: 'Home games and new events in your inbox each week.',
      calHeading: '📅 Every home game in your calendar',
      calCopy: 'Subscribe once and new home games appear automatically:',
      calNote: 'Marked shows are saved to your calendar labeled ★ Going or ♥ Interested.',
      icsFile: 'sports.ics',
      viewNote: 'Times are Eastern. Always confirm with the team. ★ picks are saved only in this browser.',
      listingsAria: 'Sports listings'
    },
    seasonal: {
      viewId: 'view-seasonal',
      noun: 'events',
      noun1: 'event',
      heroWord: 'listed',
      subtitle: 'Seasonal Events',
      mineLabel: 'My events:',
      placeholder: 'Event, place, type…',
      searchHint: 'Searches events, places, and types (matches St. = Saint, ignores accents and "the").',
      goLabel: 'Show events',
      emptyFilterTitle: 'No events match these filters.',
      emptyFilterSub: 'Try clearing a type or "New only" filter to see all events.',
      subHeading: 'Get weekly alerts by email',
      subCopy: 'Ghost tours, holiday markets, light displays and other seasonal events in your inbox each week.',
      calHeading: '📅 Every seasonal event in your calendar',
      calCopy: 'Subscribe once and new seasonal events appear automatically:',
      calNote: '',
      icsFile: 'seasonal.ics',
      viewNote: 'Ghost tours, holiday markets, holiday lights and seasonal concerts, grouped by season.',
      listingsAria: 'Seasonal listings'
    }
  }[page];

  // ---- Build normalized data model ----
  function assignUniqueNames(list) {
    var byTitle = {};
    var byTitleDate = {};
    list.forEach(function (it) {
      byTitle[it.title] = (byTitle[it.title] || 0) + 1;
      var dk = it.title + '|' + (it.date || '');
      byTitleDate[dk] = (byTitleDate[dk] || 0) + 1;
    });
    list.forEach(function (it) {
      if (byTitle[it.title] > 1 && it.date) {
        var dk = it.title + '|' + it.date;
        if (byTitleDate[dk] > 1 && it.time) {
          it.aname = it.title + ', ' + fmtShortWd(it.date) + ', ' + it.time;
        } else {
          it.aname = it.title + ', ' + fmtShortWd(it.date);
        }
      } else {
        it.aname = it.title;
      }
    });
  }

  function buildModel() {
    var items = [];
    var notes = [];
    var recent = [];
    var itemsById = {};
    var updatedText = '';
    var f1Values = [];
    var f2Values = [];

    if (page === 'concerts') {
      var BIO = (typeof BIOS !== 'undefined' && BIOS) || {};
      var allC = (typeof CONCERTS !== 'undefined' ? CONCERTS : []).slice();
      var sortKey = function (c) {
        var t = GRICS.to24(c.time);
        return c.date + pad2(t[0]) + pad2(t[1]);
      };
      allC.sort(function (a, b) { return sortKey(a).localeCompare(sortKey(b)); });

      var activeC = allC.filter(function (c) {
        return endOf(c) >= today && (c.week === 'this' || c.week === 'next' || c.week === 'later');
      });

      items = activeC.map(function (c) {
        var id = 'show-' + GRICS.id(c);
        var end = endOf(c);
        var bioObj = BIO[c.artist];
        var bioText = (bioObj && bioObj.text) || '';
        var extra = /^(classical|orchestral)$/i.test(c.genre) ? ' classical orchestral symphony concerto philharmonic' : '';
        var vExtra = c.venue === 'St. Cecilia Music Center' ? ' saint cecilia royce auditorium' : '';
        var day = anchorDate(c.date, end, WEEKS.ranges[c.week][0], today);
        var item = {
          id: id,
          kind: 'concert',
          wk: c.week,
          date: c.date,
          end: end > c.date ? end : '',
          endDate: end,
          day: day,
          time: c.time || '',
          title: c.artist,
          venue: c.venue,
          genre: c.genre,
          ticket: ticketInfo(c.artist, c.link, c.affiliate),
          ticketLabel: 'Tickets',
          isNew: isNew(c),
          added: c.added || '',
          bios: bioObj && bioObj.text ? [{ title: 'Who is this?', text: bioObj.text, source: safeSource(bioObj.source) }] : [],
          tags: [c.genre],
          facts: [[end > c.date ? 'Dates & Time' : 'Date & Time', whenLine(c.date, c.time, end > c.date ? end : '')]],
          summary: lookupSummary('concert', c.artist, c.genre, false),
          search: [c.artist, c.venue, c.genre, bioText].join(' ') + extra + vExtra,
          raw: c
        };
        itemsById[id] = item;
        return item;
      });

      assignUniqueNames(items);

      // Just Announced: upcoming concerts added within NEW_DAYS, newest first, max JUST_MAX
      recent = items
        .filter(function (it) { return ago(it.date) <= 0 && it.added && it.isNew; })
        .slice()
        .sort(function (a, b) { return b.added.localeCompare(a.added); })
        .slice(0, JUST_MAX);

      // Venue / genre select values from active items (matching app.js alphabetical sort)
      var vSet = {}, gSet = {};
      items.forEach(function (it) { vSet[it.venue] = 1; gSet[it.genre] = 1; });
      f1Values = Object.keys(vSet).sort();
      f2Values = Object.keys(gSet).sort();

      if (window.Marks) Marks.seedDemo(items.filter(function (x) { return x.wk === 'this'; }).map(function (x) { return x.id; }));
      updatedText = 'Last updated ' + (typeof LAST_UPDATED !== 'undefined' ? LAST_UPDATED : fmtMonthDayYear(today));

    } else if (page === 'sports') {
      var SBIO = (typeof SPORTS_BIOS !== 'undefined' && SPORTS_BIOS) || {};
      var teams = typeof TEAMS !== 'undefined' ? TEAMS : [];
      var rawGames = typeof GAMES !== 'undefined' ? GAMES : [];
      var rawNotes = typeof SEASON_NOTES !== 'undefined' ? SEASON_NOTES : [];

      var sportOf = function (t) {
        for (var i = 0; i < teams.length; i++) if (teams[i].name === t) return teams[i].sport || 'Sports';
        return 'Sports';
      };
      var hasVs = function (s) {
        return /^(vs\.|semifinal|championship|third-place|consolation)/i.test(s || '') || /\bvs\.\s/i.test(s || '');
      };
      var gameTitle = function (g) {
        return hasVs(g.opponent) ? g.team + ' — ' + g.opponent : g.team + ' vs. ' + g.opponent;
      };
      var bioSec = function (t) {
        var b = SBIO[t];
        return b && b.text ? { title: t, text: b.text, source: safeSource(b.source) } : null;
      };
      var gKey = function (g) { return g.date + pad2(GRICS.to24(g.time)[0]); };

      var activeGames = rawGames.filter(function (g) { return ago(g.date) <= 0; })
        .slice().sort(function (a, b) { return gKey(a).localeCompare(gKey(b)); });

      items = activeGames.map(function (g) {
        var title = gameTitle(g);
        var sp = sportOf(g.team);
        var ev = { artist: title, venue: g.venue, date: g.date, time: g.time, genre: sp, link: g.link, added: g.added };
        var id = 'game-' + GRICS.id(ev);
        var wk = WEEKS.ofDate(g.date);
        var bios = [bioSec(g.team), bioSec(g.opponent)].filter(Boolean);
        var bioText = bios.map(function (b) { return b.text; }).join(' ');
        var item = {
          id: id,
          kind: 'sport',
          wk: wk,
          date: g.date,
          end: '',
          endDate: g.date,
          day: g.date,
          time: g.time || '',
          title: title,
          team: g.team,
          opponent: g.opponent,
          venue: g.venue,
          sport: sp,
          ticket: ticketInfo(title, g.link, g.affiliate),
          ticketLabel: 'Tickets',
          isNew: isNew(g),
          added: g.added || '',
          bios: bios,
          tags: [sp],
          facts: [['Date & Time', whenLine(g.date, g.time, '')]],
          summary: lookupSummary('sport', title, g.team, false),
          search: [g.team, g.opponent, g.venue, sp, bioText].join(' '),
          raw: ev
        };
        itemsById[id] = item;
        return item;
      });

      notes = rawNotes.map(function (n) {
        var id = 'note-' + GRICS.slug(n.team);
        var sp = sportOf(n.team);
        var bio = bioSec(n.team);
        var item = {
          id: id,
          kind: 'note',
          wk: 'later',
          date: '',
          end: '',
          endDate: '',
          day: 'off',
          time: '',
          title: n.team,
          team: n.team,
          venue: n.venue || '',
          sport: sp,
          noteText: n.text || '',
          ticket: ticketInfo(n.team, n.link, n.affiliate),
          ticketLabel: 'Season info',
          isNew: isNew(n),
          added: n.added || '',
          bios: bio ? [bio] : [],
          tags: [sp, 'Off-season'],
          facts: [['Season', 'Off-season']],
          summary: lookupSummary('note', n.team, n.team, false),
          search: [n.team, n.venue || '', n.text || '', sp, bio ? bio.text : ''].join(' '),
          raw: n
        };
        itemsById[id] = item;
        return item;
      });

      assignUniqueNames(items.concat(notes));

      // Team select options: only teams with active games or off-season notes (in TEAMS order)
      var activeTeams = {};
      items.forEach(function (g) { activeTeams[g.team] = 1; });
      notes.forEach(function (n) { activeTeams[n.team] = 1; });
      f1Values = teams.map(function (t) { return t.name; }).filter(function (nm) { return activeTeams[nm]; });
      Object.keys(activeTeams).forEach(function (nm) { if (f1Values.indexOf(nm) === -1) f1Values.push(nm); });

      if (window.Marks) Marks.seedDemo(items.map(function (x) { return x.id; }));
      updatedText = 'Home games around Grand Rapids · Last updated ' + (typeof SPORTS_UPDATED !== 'undefined' ? SPORTS_UPDATED : fmtMonthDayYear(today));

    } else if (page === 'seasonal') {
      var CBIO = (typeof BIOS !== 'undefined' && BIOS) || {};
      var rawSe = typeof SEASONAL !== 'undefined' ? SEASONAL : [];
      var rawCo = typeof CONCERTS !== 'undefined' ? CONCERTS : [];

      var seEvents = rawSe.map(function (e) {
        var s = classifySeason(e.type + ' ' + e.name, e.sort);
        return Object.assign({}, e, { sec: s && s !== 'outside' ? s : 'other' });
      }).filter(function (e) { return (e.end || e.sort) >= today; });

      var seConcerts = rawCo.map(function (c) {
        return { c: c, sec: classifySeason(c.artist, c.date) };
      }).filter(function (x) {
        return x.sec && x.sec !== 'outside' && endOf(x.c) >= today;
      }).map(function (x) {
        var c = x.c;
        var end = endOf(c);
        return {
          c: c,
          sec: x.sec,
          type: 'Concert',
          name: c.artist,
          location: c.venue,
          when: fmtShortWd(c.date) + ' · ' + c.time,
          sort: c.date,
          end: end > c.date ? end : '',
          link: c.link,
          affiliate: c.affiliate,
          added: c.added
        };
      });

      var combined = seEvents.concat(seConcerts).sort(function (a, b) {
        var d = a.sort.localeCompare(b.sort);
        if (d) return d;
        var sa = a.c ? GRICS.startISO(a.c) : '';
        var sb = b.c ? GRICS.startISO(b.c) : '';
        return sa.localeCompare(sb);
      });

      items = combined.map(function (e) {
        var id = e.c ? 'show-' + GRICS.id(e.c) : 'ev-' + GRICS.slug(e.sort + '-' + e.name);
        var endDate = e.end || e.sort;
        var wks = WEEKS.overlaps(e.sort, endDate);
        var bioObj = e.c && CBIO[e.c.artist];
        var seasonLab = SEASON_LABEL[e.sec] || 'Other Seasonal';
        var item = {
          id: id,
          kind: 'seasonal',
          isConcert: Boolean(e.c),
          weeks: wks,
          date: e.sort,
          sort: e.sort,
          end: e.end && e.end > e.sort ? e.end : '',
          endDate: endDate,
          time: e.c ? (e.c.time || '') : '',
          when: e.when || '',
          title: e.name,
          venue: e.location,
          type: e.type,
          seasonKey: e.sec,
          season: seasonLab,
          ticket: ticketInfo(e.name, e.link, e.affiliate),
          ticketLabel: 'Tickets',
          isNew: isNew(e),
          added: e.added || '',
          bios: bioObj && bioObj.text ? [{ title: 'Who is this?', text: bioObj.text, source: safeSource(bioObj.source) }] : [],
          tags: [e.type, seasonLab],
          facts: e.c
            ? [['Date & Time', whenLine(e.sort, e.c.time, e.end && e.end > e.sort ? e.end : '')]]
            : [['When', e.when]],
          summary: lookupSummary('seasonal', e.name, e.c ? e.c.genre : e.type, Boolean(e.c)),
          search: [e.name, e.location, e.type, e.when, bioObj ? bioObj.text : ''].join(' '),
          raw: e.c || e
        };
        itemsById[id] = item;
        return item;
      });

      assignUniqueNames(items);

      var tSet = {};
      items.forEach(function (it) { tSet[it.type] = 1; });
      f1Values = Object.keys(tSet).sort();

      if (window.Marks) Marks.seedDemo(items.map(function (x) { return x.id; }));
      var latest = items.map(function (it) { return it.added; }).filter(Boolean).sort().pop();
      updatedText = 'Last updated ' + (latest ? fmtMonthDayYear(latest) : fmtMonthDayYear(today));
    }

    // Week counts
    var weekCounts = { this: 0, next: 0, later: 0 };
    if (page === 'seasonal') {
      items.forEach(function (it) {
        it.weeks.forEach(function (w) { weekCounts[w] = (weekCounts[w] || 0) + 1; });
      });
    } else {
      items.forEach(function (it) { weekCounts[it.wk] = (weekCounts[it.wk] || 0) + 1; });
      if (page === 'sports') weekCounts.later += notes.length;
    }

    var defaultWeek = ['this', 'next', 'later'].filter(function (w) { return weekCounts[w] > 0; })[0] || 'this';

    return {
      items: items,
      notes: notes,
      recent: recent,
      itemsById: itemsById,
      weekCounts: weekCounts,
      defaultWeek: defaultWeek,
      f1Values: f1Values,
      f2Values: f2Values,
      updatedText: updatedText
    };
  }

  var MODEL = buildModel();

  // ---- Compute Plan-by-when tiles from live data (hide zero tiles) ----
  function overlap(a, b, f, to) {
    var end = b || a;
    return a <= to && end >= f;
  }
  function countRange(f, to) {
    var n = 0;
    if (page === 'concerts') {
      MODEL.items.forEach(function (c) {
        var st = c.date < today ? c.day : c.date;
        if (overlap(st, c.endDate, f, to)) n++;
      });
    } else if (page === 'sports') {
      MODEL.items.forEach(function (g) {
        if (g.date >= f && g.date <= to) n++;
      });
    } else {
      MODEL.items.forEach(function (e) {
        if (overlap(e.sort, e.endDate, f, to)) n++;
      });
    }
    return n;
  }

  function buildTiles() {
    var p = parseYMD(today);
    var fri = addD(WEEKS.thisMon, 4);
    var sun = addD(WEEKS.thisMon, 6);
    var nextSun = addD(WEEKS.nextMon, 6);
    var friP = parseYMD(fri), sunP = parseYMD(sun);
    var wkSub = friP.m === sunP.m
      ? 'Fri–Sun · ' + MON_S[friP.m - 1] + ' ' + friP.d + '–' + sunP.d
      : 'Fri–Sun · ' + MON_S[friP.m - 1] + ' ' + friP.d + ' – ' + MON_S[sunP.m - 1] + ' ' + sunP.d;

    var defs = [];
    // Today
    defs.push({ kind: 'today', label: 'Today', sub: fmtShortWd(today), from: today, to: today });
    // This weekend (only if Sunday of this week hasn't passed)
    if (sun >= today) {
      defs.push({ kind: 'weekend', label: 'This weekend', sub: wkSub, from: fri < today ? today : fri, to: sun });
    }
    // Next week (tab switcher)
    defs.push({
      kind: 'next',
      label: 'Next week',
      sub: shortMD(WEEKS.nextMon) + ' – ' + shortMD(nextSun),
      tileWeek: 'next',
      count: MODEL.weekCounts.next
    });
    // Current month & next month
    for (var i = 0; i < 2; i++) {
      var mm = ((p.m - 1 + i) % 12) + 1;
      var yy = p.y + Math.floor((p.m - 1 + i) / 12);
      var st = i === 0 ? today : yy + '-' + pad2(mm) + '-01';
      var en = monthEnd(yy, mm);
      defs.push({
        kind: 'month',
        label: MON_L[mm - 1],
        sub: i === 0 ? 'Rest of the month' : 'Whole month',
        from: st,
        to: en
      });
    }
    // Month+2 and beyond
    var mm2 = ((p.m - 1 + 2) % 12) + 1;
    var yy2 = p.y + Math.floor((p.m - 1 + 2) / 12);
    defs.push({
      kind: 'beyond',
      label: MON_L[mm2 - 1] + ' and beyond',
      sub: 'Everything further out',
      from: yy2 + '-' + pad2(mm2) + '-01',
      to: '2099-12-31'
    });

    var out = [];
    defs.forEach(function (d) {
      var n = d.tileWeek ? d.count : countRange(d.from, d.to);
      if (n > 0) {
        d.count = n;
        out.push(d);
      }
    });
    return out;
  }

  var TILES = buildTiles();

  // ---- HTML builders ----
  function renderMasthead() {
    var header = document.querySelector('header.masthead');
    if (!header) return;
    var p = parseYMD(today);
    var slimDate = WD_S[utcDow(today)] + ',<br>' + MON_S[p.m - 1] + ' ' + p.d;
    var totalUnique = page === 'sports' ? MODEL.items.length + MODEL.notes.length : MODEL.items.length;
    var thisCount = MODEL.weekCounts.this;
    var weekNoun = thisCount === 1 ? CFG.noun1 : CFG.noun;
    var totalNoun = totalUnique === 1 ? CFG.noun1 : CFG.noun;
    var liveLine = page === 'seasonal'
      ? thisCount + ' ' + weekNoun + ' on this week · ' + totalUnique + ' ' + totalNoun + ' ' + CFG.heroWord
      : thisCount + ' ' + weekNoun + ' this week · ' + totalUnique + ' ' + totalNoun + ' ' + CFG.heroWord;
    var weekNames = { this: 'This Week', next: 'Next Week', later: 'Later' };
    var subText = page === 'seasonal' ? CFG.subtitle : CFG.subtitle + ', ' + weekNames[MODEL.defaultWeek];

    header.innerHTML =
      '<div class="wrap">' +
        '<div class="mast-utility">' +
          '<p class="updated-line">' + h(MODEL.updatedText) + '</p>' +
        '</div>' +
        '<div class="mast-hero">' +
          '<div class="mast-type">' +
            '<p class="mast-kicker reveal">West Michigan · Concerts · Sports · Craft Shows · Classes · Seasonal</p>' +
            '<h1 class="mast-title reveal reveal-2"><span class="mast-line">Grand Rapids</span><span class="mast-line mast-line-2">Happenings</span></h1>' +
            '<p class="mast-sub-row reveal reveal-3"><span class="mast-subtitle" id="mast-subtitle">' + h(subText) + '</span><span class="mast-edition">' + h(fmtLongDate(today)) + '</span></p>' +
            '<p class="hero-live" id="hero-live">' + h(liveLine) + '</p>' +
            '<span class="m-slim-date">' + slimDate + '</span>' +
            '<button type="button" class="m-filters-btn" id="m-filters-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="filters"><svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"></path></svg> <span>Filters</span><span class="m-badge" hidden></span></button>' +
            '<a class="hdr-submit hdr-submit-top" href="submit.html" aria-label="+ Submit an event"><span aria-hidden="true">+ Submit</span></a>' +
            '<button type="button" class="m-search-btn" id="m-search-btn" aria-label="Search" aria-expanded="false" aria-controls="hero-search-slot"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg></button>' +
            '<div class="hero-search-slot" id="hero-search-slot"></div>' +
          '</div>' +
          '<figure class="city-plate plate-reveal">' +
            '<div class="city-plate-mat">' +
              '<img src="assets/brand/cityscape.png' + h(VER) + '" width="403" height="310" alt="">' +
            '</div>' +
            '<figcaption><span>Grand Rapids</span><span>Michigan</span></figcaption>' +
          '</figure>' +
        '</div>' +
        '<nav class="section-nav rule-reveal" aria-label="Section">' +
          '<a href="index.html' + h(VER) + '"' + (page === 'concerts' ? ' aria-current="page"' : '') + '>Concerts</a>' +
          '<a href="sports.html' + h(VER) + '"' + (page === 'sports' ? ' aria-current="page"' : '') + '>Sports</a>' +
          '<a href="craft-shows.html' + h(VER) + '">Craft Shows</a>' +
          '<a href="classes.html' + h(VER) + '">Classes</a>' +
          '<a href="seasonal.html' + h(VER) + '"' + (page === 'seasonal' ? ' aria-current="page"' : '') + '>Seasonal</a>' +
          '<a href="app.html' + h(VER) + '">App</a>' +
          '<a class="hdr-submit" href="submit.html">+ Submit an event</a>' +
          '<button type="button" class="nav-account" id="nav-account">Sign in</button>' +
        '</nav>' +
        '<div class="hdr-submit-row"><a class="hdr-submit" href="submit.html">+ Submit an event</a></div>' +
      '</div>';
  }

  function optionsHTML(values, allLabel) {
    return '<option value="">' + h(allLabel) + '</option>' +
      values.map(function (v) { return '<option value="' + h(v) + '">' + h(v) + '</option>'; }).join('');
  }

  function renderCommandZone() {
    var f1Key = page === 'concerts' ? 'venue' : (page === 'sports' ? 'team' : 'type');
    var f1Label = page === 'concerts' ? 'Venue:' : (page === 'sports' ? 'Team:' : 'Type:');
    var f1All = page === 'concerts' ? 'All venues' : (page === 'sports' ? 'All teams' : 'All types');

    var f2HTML = '';
    if (page === 'concerts') {
      f2HTML =
        '<div class="filter-group">' +
          '<label class="field-label pill-prefix" for="f-genre">Genre:</label>' +
          '<select id="f-genre" class="filter-select" data-filter="genre">' + optionsHTML(MODEL.f2Values, 'All genres') + '</select>' +
        '</div>';
    }

    var defTo = addD(today, 30);
    var to3m = addMonths(today, 3);
    var to6m = addMonths(today, 6);
    var viewNoteHTML = CFG.viewNote ? '<p class="view-note">' + h(CFG.viewNote) + '</p>' : '';

    return (
      '<section class="command-zone" aria-label="Search and filter ' + h(CFG.noun) + '">' +
        '<div class="search-bar" role="search">' +
          '<label class="field-label" for="f-q">Search</label>' +
          '<div class="search-input-wrap">' +
            '<svg class="search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>' +
            '<input type="search" id="f-q" class="search-input" data-filter="q" placeholder="' + h(CFG.placeholder) + '" enterkeyhint="search" autocomplete="off" aria-describedby="search-hint">' +
          '</div>' +
          '<p class="search-hint" id="search-hint">' + h(CFG.searchHint) + '</p>' +
        '</div>' +
        '<details class="filter-disclosure" open id="filters">' +
          '<summary><svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"></path></svg> Filters &amp; dates<span class="filter-active" data-filter-active hidden></span></summary>' +
          '<div class="filter-panel">' +
            '<div class="filter-bar">' +
              '<div class="filter-group">' +
                '<label class="field-label pill-prefix" for="f-' + f1Key + '">' + h(f1Label) + '</label>' +
                '<select id="f-' + f1Key + '" class="filter-select" data-filter="' + f1Key + '">' + optionsHTML(MODEL.f1Values, f1All) + '</select>' +
              '</div>' +
              f2HTML +
              '<div class="filter-group">' +
                '<label class="field-label pill-prefix" for="f-mine">' + h(CFG.mineLabel) + '</label>' +
                '<select id="f-mine" class="filter-select" data-filter="mine">' +
                  '<option value="">Everything</option>' +
                  '<option value="all">Going + Interested</option>' +
                  '<option value="going">★ Going only</option>' +
                  '<option value="interested">♥ Interested only</option>' +
                '</select>' +
              '</div>' +
              '<label class="check-label"><input type="checkbox" id="f-new" data-filter="new"> New only</label>' +
              '<button type="button" id="f-clear" class="btn-quiet" data-clear>Clear</button>' +
            '</div>' +
            '<div class="dates-row">' +
              '<p class="dates-ask">Looking for something further out?</p>' +
              '<details class="dates-pop">' +
                '<summary class="dates-pop-btn"><span aria-hidden="true">📅</span> Dates</summary>' +
                '<div class="dates-pop-panel">' +
                  '<div class="date-panel" id="date-panel">' +
                    '<div class="date-inputs">' +
                      '<div class="field-stack">' +
                        '<label class="field-label" for="r-from">From</label>' +
                        '<input type="date" id="r-from" class="date-input" value="' + h(today) + '">' +
                      '</div>' +
                      '<div class="field-stack">' +
                        '<label class="field-label" for="r-to">To</label>' +
                        '<input type="date" id="r-to" class="date-input" value="' + h(defTo) + '">' +
                      '</div>' +
                    '</div>' +
                    '<div class="date-chips" role="group" aria-label="Quick date ranges for ' + h(CFG.noun) + '">' +
                      '<button type="button" class="chip-btn" data-range-from="' + h(today) + '" data-range-to="' + h(defTo) + '" aria-pressed="false">Next 30 days</button>' +
                      '<button type="button" class="chip-btn" data-range-from="' + h(today) + '" data-range-to="' + h(to3m) + '" aria-pressed="false">Next 3 months</button>' +
                      '<button type="button" class="chip-btn" data-range-from="' + h(today) + '" data-range-to="' + h(to6m) + '" aria-pressed="false">Next 6 months</button>' +
                    '</div>' +
                    '<div class="date-actions">' +
                      '<button type="button" class="btn-primary" data-range-go>' + h(CFG.goLabel) + '</button>' +
                      '<button type="button" class="btn-quiet" data-range-back>Back to this week</button>' +
                    '</div>' +
                  '</div>' +
                '</div>' +
              '</details>' +
            '</div>' +
          '</div>' +
        '</details>' +
        viewNoteHTML +
      '</section>'
    );
  }

  var JA_SPARK_SVG = '<svg class="ja-spark" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 2.5l2.2 5.6 5.8.4-4.5 3.7 1.5 5.6L12 14.7l-5 3.1 1.5-5.6L4 8.5l5.8-.4z"/></svg>';

  function renderJustAnnounced() {
    if (page !== 'concerts' || !MODEL.recent.length) return '';
    var lis = MODEL.recent.map(function (it) {
      var meta = it.venue + ' · ' + fmtShortWd(it.date) + ' · added ' + fmtShortWd(it.added);
      return '<li><a class="just-link" href="#' + h(it.id) + '" data-jump-id="' + h(it.id) + '">' +
        '<span class="just-title">' + h(it.title) + '</span> ' +
        '<span class="just-meta">' + h(meta) + '</span>' +
        (it.isNew ? ' <span class="new-badge">NEW</span>' : '') +
        '</a></li>';
    }).join('');
    var n = MODEL.recent.length;
    return (
      '<details class="just-box ja-a" id="just">' +
        '<summary aria-expanded="false">' +
          JA_SPARK_SVG +
          ' <span class="ja-title">Just Announced</span> ' +
          '<span class="ja-badge just-count">' + n + ' new</span> ' +
          '<span class="ja-cta"><span class="ja-cta-closed">See what\'s new <span aria-hidden="true">›</span></span><span class="ja-cta-open">Hide list <span aria-hidden="true">▴</span></span></span>' +
        '</summary>' +
        '<ol class="just-list">' + lis + '</ol>' +
      '</details>'
    );
  }

  // The This Week / Next Week / Later tab bar was removed (Bill, 2026-12-12): the big "Plan by when" boxes are the
  // single date picker. The chapter bar now only carries the result count.
  function renderChapterBar() {
    return (
      '<div class="chapter-bar chapter-bar-count">' +
        '<p class="result-count" id="result-count"></p>' +
      '</div>' +
      // The spoken copy lives outside .chapter-bar, which is hidden on phones and at 320 px zoom (a hidden live region says nothing).
      '<p class="sr-only" id="result-live" role="status" aria-live="polite" aria-atomic="true"></p>'
    );
  }

  function renderChipStrip() {
    var counts = {};
    var allLabel = page === 'concerts' ? 'All genres' : (page === 'sports' ? 'All teams' : 'All types');
    var groupLabel = page === 'concerts' ? 'Genre' : (page === 'sports' ? 'Team' : 'Type');
    var pluralNoun = page === 'concerts' ? 'genres' : (page === 'sports' ? 'teams' : 'types');
    var stripId = 'chip-strip-' + page;
    var total = 0;

    if (page === 'concerts') {
      MODEL.items.forEach(function (it) { counts[it.genre] = (counts[it.genre] || 0) + 1; total++; });
    } else if (page === 'sports') {
      MODEL.items.forEach(function (it) { counts[it.team] = (counts[it.team] || 0) + 1; total++; });
      MODEL.notes.forEach(function (n) { counts[n.team] = (counts[n.team] || 0) + 1; total++; });
    } else {
      MODEL.items.forEach(function (it) { counts[it.type] = (counts[it.type] || 0) + 1; total++; });
    }

    if (!total) return '';

    var entries = Object.keys(counts)
      .filter(function (k) { return counts[k] > 0; })
      .sort(function (a, b) { return (counts[b] - counts[a]) || a.toLowerCase().localeCompare(b.toLowerCase()); });

    var btns = ['<button type="button" class="gchip" data-chip="" aria-pressed="true">' + h(allLabel) + ' <span class="gchip-count">' + total + '</span></button>'];
    entries.forEach(function (k) {
      btns.push('<button type="button" class="gchip" data-chip="' + h(k) + '" aria-pressed="false">' + h(k) + ' <span class="gchip-count">' + counts[k] + '</span></button>');
    });

    return (
      '<div class="cs-block">' +
        '<div class="cs-row at-start">' +
          '<button type="button" class="cs-arrow cs-prev" disabled aria-disabled="true" aria-label="Show earlier ' + h(pluralNoun) + '" aria-controls="' + h(stripId) + '">' +
            '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5 8 12l7 7"/></svg>' +
          '</button>' +
          '<div class="chip-strip-wrap">' +
            '<div class="chip-strip" id="' + h(stripId) + '" role="group" aria-label="' + h(groupLabel) + ' shortcuts (' + h(CFG.noun) + ')">' +
              btns.join('') +
            '</div>' +
          '</div>' +
          '<button type="button" class="cs-arrow cs-next" aria-label="Show more ' + h(pluralNoun) + '" aria-controls="' + h(stripId) + '">' +
            '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>' +
          '</button>' +
        '</div>' +
        '<p class="cs-hint">Swipe sideways for more ' + h(pluralNoun) + ' <span aria-hidden="true">›</span></p>' +
      '</div>'
    );
  }

  function renderTileBoard() {
    if (!TILES.length) return '';
    var hasToday = TILES[0].kind === 'today';
    var gridCls = 'tile-grid' + (!hasToday ? ' no-today' : '') + (TILES.length === 1 ? ' only-one' : '');
    var gridStyle = '--tile-count:' + TILES.length + ';--tile-rest:' + Math.max(1, TILES.length - 1) + ';';
    var btns = TILES.map(function (t) {
      var attr = t.tileWeek
        ? 'data-tile-week="' + h(t.tileWeek) + '"'
        : 'data-quick-from="' + h(t.from) + '" data-quick-to="' + h(t.to) + '"';
      var noun = t.count === 1 ? CFG.noun1 : CFG.noun;
      return '<button type="button" class="tile tile-' + h(t.kind) + '" ' + attr + ' aria-pressed="false">' +
        '<span class="tile-label">' + h(t.label) + '</span>' +
        '<span class="tile-count">' + t.count + '</span>' +
        '<span class="tile-noun">' + h(noun) + '</span>' +
        '<span class="tile-sub">' + h(t.sub) + '</span>' +
        '</button>';
    }).join('');

    return (
      '<section class="tile-board" aria-label="Browse ' + h(CFG.noun) + ' by time">' +
        '<h2 class="tile-board-title">Plan by when</h2>' +
        '<div class="' + gridCls + '" style="' + gridStyle + '">' + btns + '</div>' +
      '</section>'
    );
  }

  function rowTimeHTML(time, end, date) {
    if (time && !isClock(time)) {
      return '<div class="show-time-note">' + h(time) + '</div>';
    }
    if (time && time.indexOf('&') !== -1) {
      return '<div class="show-time show-time-multi">' + h(time) + ' <span class="row-tz">ET</span></div>';
    }
    var thru = end && end > date ? '<span class="row-thru">through ' + h(shortMD(end)) + '</span>' : '';
    return '<div class="show-time"><span class="row-clock">' + h(time) + ' <span class="row-tz">ET</span></span>' + thru + '</div>';
  }

  function pickBadgeHTML(id) {
    if (!window.Marks) return '';
    var st = Marks.state(id);
    if (st === 'going') return '<span class="pick-badge pick-badge--going">★ Going</span>';
    if (st === 'interested') return '<span class="pick-badge pick-badge--interested">♥ Interested</span>';
    return '';
  }

  function ftcHTML(ticket, cls) {
    if (!ticket || !ticket.affiliate) return '';
    return '<p class="' + (cls || 'ftc-note') + '">Affiliate link — we may earn a commission. <a href="about.html#disclosure">Learn more</a></p>';
  }

  // Action-row icons: each shape is defined once per page in ICON_SPRITE (inline <symbol>s); rows point to it with <use href="#grh-qa-...">.
  var ICON_SPRITE = '<svg class="grh-sprite" aria-hidden="true" focusable="false" width="0" height="0"><symbol id="grh-qa-info" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.2"/></symbol><symbol id="grh-qa-star" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M12 3.2l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2l-5.4 2.9 1-6.1L3.2 9.7l6.1-.9z"/></symbol><symbol id="grh-qa-heart" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></symbol><symbol id="grh-qa-share" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.4 10.8l7.2-4.4M8.4 13.2l7.2 4.4"/></symbol><symbol id="grh-qa-cal" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></symbol><symbol id="grh-qa-map" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/></symbol><symbol id="grh-qa-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.6"><path d="M6 9l6 6 6-6"/></symbol><symbol id="grh-qa-star-fill" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2l-5.4 2.9 1-6.1L3.2 9.7l6.1-.9z"/></symbol><symbol id="grh-qa-heart-fill" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></symbol></svg>';
  function qaIcon(name, size) {
    size = size || 22;
    return '<svg class="qa-ico' + (size === 16 ? ' qa-ico-sm' : '') + '" aria-hidden="true"><use href="#grh-qa-' + name + '"/></svg>';
  }
  function qaPickLabel(kind, on) {
    return (kind === 'going' ? 'Going' : 'Interested') + (on ? ' \u2713' : '');
  }
  var QA_ICO_INFO = qaIcon('info');
  var QA_ICO_GOING = qaIcon('star');
  var QA_ICO_INTERESTED = qaIcon('heart');
  var QA_ICO_SHARE = qaIcon('share');
  var QA_ICO_CAL = qaIcon('cal');
  var QA_ICO_MAP = qaIcon('map');
  var QA_ICO_CHEV = qaIcon('chev', 16);

  function renderActionRow(item, linerId, panelWk) {
    var a = h(item.aname);
    var id = h(item.id);
    var lid = h(linerId);
    var isNote = item.kind === 'note';
    var isSeasonal = item.kind === 'seasonal';
    var popSuffix = isSeasonal ? item.id + '-' + panelWk : item.id;
    var detText = (item.bios && item.bios.length) ? 'Details & bio' : 'Details';
    var cur = window.Marks ? Marks.state(item.id) : '';

    var html = '<div class="qa-row" role="group" aria-label="Actions for ' + a + '">';
    html += '<button type="button" class="qa qa-details" data-toggle-liner="' + lid + '" aria-expanded="false" aria-controls="' + lid + '" aria-label="' + h(detText) + ' for ' + a + '">' + QA_ICO_INFO + '<span class="qa-label">' + h(detText) + '</span></button>';

    if (!isNote) {
      html += '<button type="button" class="qa b going' + (cur === 'going' ? ' on' : '') + '" data-pick="going" data-show="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-pressed="' + String(cur === 'going') + '" aria-label="' + qaPickLabel('going', cur === 'going') + ': ' + a + '">' + qaIcon(cur === 'going' ? 'star-fill' : 'star') + '<span class="qa-label">' + qaPickLabel('going', cur === 'going') + '</span></button>';
      html += '<button type="button" class="qa b interested' + (cur === 'interested' ? ' on' : '') + '" data-pick="interested" data-show="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-pressed="' + String(cur === 'interested') + '" aria-label="' + qaPickLabel('interested', cur === 'interested') + ': ' + a + '">' + qaIcon(cur === 'interested' ? 'heart-fill' : 'heart') + '<span class="qa-label">' + qaPickLabel('interested', cur === 'interested') + '</span></button>';
    }

    html += '<button type="button" class="qa b share" data-share="' + id + '" data-id="' + id + '" data-title="' + a + '" aria-label="Share ' + a + '">' + QA_ICO_SHARE + '<span class="qa-label">Share</span></button>';

    if (!isNote) {
      var calId = h('cal-' + popSuffix);
      html += '<span class="qa-group">' +
        '<button type="button" class="qa qa-trigger" data-qa-trigger="cal" aria-expanded="false" aria-controls="' + calId + '" aria-label="Calendar: choose Apple or Google for ' + a + '">' + QA_ICO_CAL + '<span class="qa-label">Calendar</span>' + QA_ICO_CHEV + '</button>' +
        '<div class="qa-pop" id="' + calId + '" role="group" aria-label="Add to calendar" data-lazy-pop="cal" data-item-id="' + id + '" hidden></div>' +
      '</span>';
    }

    if (!isNote && item.venue) {
      var mapId = h('map-' + popSuffix);
      html += '<span class="qa-group">' +
        '<button type="button" class="qa qa-trigger" data-qa-trigger="map" aria-expanded="false" aria-controls="' + mapId + '" aria-label="Map: choose Google or Apple for ' + a + '">' + QA_ICO_MAP + '<span class="qa-label">Map</span>' + QA_ICO_CHEV + '</button>' +
        '<div class="qa-pop" id="' + mapId + '" role="group" aria-label="Open map" data-lazy-pop="map" data-item-id="' + id + '" hidden></div>' +
      '</span>';
    }

    html += '</div>';
    return html;
  }

  // First ~180 characters of a bio, cut at a word boundary. CSS clips it to one line; the cap keeps the page small.
  function teaserText(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= 180) return t;
    var cut = t.slice(0, 180);
    var sp = cut.lastIndexOf(' ');
    return (sp > 100 ? cut.slice(0, sp) : cut).replace(/[\s,;:.\-\u2013\u2014]+$/, '') + '\u2026';
  }

  function renderRow(item, panelWk) {
    var isSeasonal = item.kind === 'seasonal';
    var lid = isSeasonal ? 'liner-' + item.id + '-' + panelWk : 'liner-' + item.id;
    var a = h(item.aname);
    var t = h(item.title);
    var markCls = window.Marks ? Marks.cardClass(item.id) : '';

    var artClasses = ['show-item', 'card'];
    if (item.kind === 'note') artClasses.push('note-item');
    if (isSeasonal) {
      artClasses.push('seasonal-item');
      if (item.isConcert) artClasses.push('seasonal-concert');
    }
    if (markCls) artClasses.push(markCls.trim());

    var attrs = [
      'class="' + artClasses.join(' ') + '"',
      !isSeasonal ? 'id="' + h(item.id) + '"' : '',
      'data-id="' + h(item.id) + '"',
      'data-liner="' + h(lid) + '"',
      'data-kind="' + h(item.kind) + '"',
      'data-week="' + h(isSeasonal ? panelWk : item.wk) + '"',
      isSeasonal ? 'data-weeks="' + h(item.weeks.join(' ')) + '"' : '',
      !isSeasonal ? 'data-day="' + h(item.day) + '"' : '',
      item.date ? (isSeasonal ? 'data-sort="' + h(item.sort) + '"' : 'data-date="' + h(item.date) + '"') : '',
      item.endDate ? 'data-end="' + h(item.endDate) + '"' : '',
      'data-venue="' + h(item.venue) + '"',
      item.genre ? 'data-genre="' + h(item.genre) + '"' : '',
      item.team ? 'data-team="' + h(item.team) + '"' : '',
      item.type ? 'data-type="' + h(item.type) + '"' : '',
      item.season ? 'data-season="' + h(item.season) + '"' : '',
      'data-new="' + (item.isNew ? 'true' : 'false') + '"'
    ].filter(Boolean).join(' ');

    var timeCol = '';
    if (item.kind === 'note') {
      timeCol = '<div class="show-time-note">Off season</div>';
    } else if (!isSeasonal) {
      timeCol = rowTimeHTML(item.time, item.end, item.date);
    } else if (item.isConcert) {
      timeCol = rowTimeHTML(item.time, item.end, item.sort);
    }

    var subHTML = '';
    if (item.kind === 'note') {
      subHTML = '<p class="show-sub">' + h(item.sport) + ' · Off-season <span class="pick-slot">' + pickBadgeHTML(item.id) + '</span></p>';
    } else if (item.kind === 'sport') {
      subHTML = '<p class="show-sub"><span class="show-sub-venue">' + h(item.venue) + '</span> · ' + h(item.sport) + ' <span class="pick-slot">' + pickBadgeHTML(item.id) + '</span></p>';
    } else if (isSeasonal) {
      subHTML = '<p class="show-sub"><span class="show-sub-venue">' + h(item.venue) + '</span> · ' + h(item.type) + ' <span class="pick-slot">' + pickBadgeHTML(item.id) + '</span></p>';
    } else {
      subHTML = '<p class="show-sub"><span class="show-sub-venue">' + h(item.venue) + '</span> · ' + h(item.genre) + ' <span class="pick-slot">' + pickBadgeHTML(item.id) + '</span></p>';
    }

    // Fix A: for non-concert seasonal items, .seasonal-when sits INSIDE .show-main BELOW title and venue line
    // Glanceable micro-facts (split-pane v1): only facts the listing itself states; never the venue.
    var rfacts = [];
    if (/^\s*free\b/i.test(item.title || '') || /\bfree (admission|entry|show|concert|event)\b/i.test(item.title || '')) rfacts.push(['free', 'Free']);
    if (isSeasonal && !item.isConcert && item.endDate && item.endDate > item.date) rfacts.push(['run', 'Through ' + shortMD(item.endDate)]);
    var rowFactsHTML = rfacts.length ? '<ul class="row-facts" aria-label="Quick facts">' + rfacts.map(function (f) { return '<li class="row-fact ' + f[0] + '">' + h(f[1]) + '</li>'; }).join('') + '</ul>' : '';

    var seasonalWhenHTML = (isSeasonal && !item.isConcert && item.when)
      ? '<p class="seasonal-when">' + h(item.when) + '</p>'
      : '';

    var summaryHTML = item.summary ? '<p class="row-summary">' + h(item.summary) + '</p>' : '';
    // Zero-click teaser: a listing that has a bio but no summary line shows the start of the bio on the card (one line, clipped by CSS).
    if (!summaryHTML && item.bios && item.bios.length && item.bios[0].text) {
      summaryHTML = '<p class="row-summary row-teaser">' + h(teaserText(item.bios[0].text)) + '</p>';
    }

    var ticketAria = item.kind === 'note'
      ? 'Season info for ' + a
      : (isSeasonal ? 'Tickets and info for ' + a : 'Tickets for ' + a);
    var relAttr = item.ticket.affiliate ? 'noopener sponsored' : 'noopener';
    var actionsCls = 'show-actions' + (item.ticket.affiliate ? ' has-ftc' : '');

    return (
      '<article ' + attrs + '>' +
        '<div class="show-row">' +
          timeCol +
          '<div class="show-main">' +
            '<h3 class="show-title-h"><button type="button" class="show-title-btn" aria-expanded="false" aria-controls="' + h(lid) + '" aria-label="Details for ' + a + '">' + t + '</button>' + (item.isNew ? '<span class="new-badge">NEW</span>' : '') + '</h3>' +
            subHTML +
            seasonalWhenHTML +
            rowFactsHTML +
            summaryHTML +
          '</div>' +
          '<div class="' + actionsCls + '">' +
            (item.ticket.ok ? '<a class="btn-primary primary" href="' + h(item.ticket.href) + '" target="_blank" rel="' + relAttr + '" data-title="' + a + '" aria-label="' + ticketAria + '">' + h(item.ticketLabel) + '</a>' : '') +
            ftcHTML(item.ticket, 'ftc-note') +
          '</div>' +
        '</div>' +
        renderActionRow(item, lid, panelWk) +
        '<div class="liner-note" id="' + h(lid) + '" role="region" aria-label="Details for ' + a + '" data-item-id="' + h(item.id) + '" data-lazy-liner hidden></div>' +
      '</article>'
    );
  }

  function renderDayHeader(day, count, noun) {
    if (day === 'off') {
      return (
        '<div class="day-header day-header-off">' +
          '<div class="day-header-left">' +
            '<div class="day-meta">' +
              '<h2 class="day-weekday">Off-season</h2>' +
              '<span class="day-month">Teams between seasons</span>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }
    var p = parseYMD(day);
    var wd = WD_S[utcDow(day)];
    var todayTag = day === today ? ' <span class="day-today-tag">· Today</span>' : '';
    return (
      '<div class="day-header">' +
        '<div class="day-header-left">' +
          '<span class="day-num" aria-hidden="true">' + pad2(p.d) + '</span>' +
          '<div class="day-meta">' +
            '<h2 class="day-weekday">' + h(wd) + ' · ' + h(MON_S[p.m - 1]) + ' ' + p.d + todayTag + '</h2>' +
            '<span class="day-month">' + h(MON_L[p.m - 1]) + ' ' + p.y + '</span>' +
          '</div>' +
        '</div>' +
        '<span class="day-count" data-noun="' + h(noun) + '">' + count + ' ' + (count === 1 ? noun : noun + 's') + '</span>' +
      '</div>'
    );
  }

  function groupByDay(list) {
    var map = {};
    var order = [];
    list.forEach(function (it) {
      if (!map[it.day]) { map[it.day] = []; order.push(it.day); }
      map[it.day].push(it);
    });
    return { order: order, map: map };
  }

  // ---- Week panels: rendered on demand, only for the time window being shown ----
  // grh-ui.js calls renderPanel(key, list, opts) with the rows that match the current filters for that window.
  // The first batch of day groups is returned in html; later day groups come back as chunks that the UI adds
  // when "Show more" is pressed, so the page never builds all listings at once.
  var PANEL_PREFIX = page === 'concerts' ? 'c' : (page === 'sports' ? 'sp' : 'se');
  var PANEL_KEYS = page === 'seasonal' ? ['this', 'next', 'later', 'all'] : ['this', 'next', 'later'];
  function panelId(key) { return PANEL_PREFIX + '-panel-' + key; }
  function panelShells() {
    return PANEL_KEYS.map(function (k) {
      return '<div class="week-panel" id="' + panelId(k) + '" data-week-panel="' + k + '" hidden></div>';
    }).join('');
  }
  function emptyPanelHTML(key) {
    var msg;
    if (page === 'concerts') msg = key === 'this' ? 'No shows this week.' : (key === 'next' ? 'No shows next week.' : 'Nothing listed later yet.');
    else if (page === 'sports') msg = key === 'this' ? 'No home games this week.' : (key === 'next' ? 'No home games next week.' : 'No home games later yet.');
    else msg = 'No seasonal events ' + (key === 'this' ? 'this week.' : (key === 'next' ? 'next week.' : 'later yet.'));
    return '<div class="empty-box"><p>' + msg + '</p></div>';
  }

  function dayLedger(list, key, noun, firstMin, notes) {
    var grp = groupByDay(list);
    var keys = grp.order;
    var firstKeys = keys, restKeys = [];
    if (firstMin && keys.length) {
      var cum = 0;
      for (var i = 0; i < keys.length; i++) {
        cum += grp.map[keys[i]].length;
        if (cum >= firstMin) {
          firstKeys = keys.slice(0, i + 1);
          restKeys = keys.slice(i + 1);
          break;
        }
      }
    }
    function dayBlock(k) {
      var rows = grp.map[k].map(function (c) { return renderRow(c, key); }).join('');
      return '<div class="day-group" data-day="' + h(k) + '">' + renderDayHeader(k, grp.map[k].length, noun) + rows + '</div>';
    }
    var noteN = notes ? notes.length : 0;
    var total = list.length + noteN;
    var firstN = firstKeys.reduce(function (n, k) { return n + grp.map[k].length; }, 0) + noteN;
    var html = firstKeys.map(dayBlock).join('');
    var chunks = [];
    if (restKeys.length) {
      // later day groups come in chunks of about 24 listings per "Show more" press
      var running = firstN, buf = '', bufN = 0, bufIds = [];
      var flush = function () {
        if (!bufN) return;
        chunks.push({ html: '<div class="batch-chunk">' + buf + '</div>', through: running, ids: bufIds });
        buf = ''; bufN = 0; bufIds = [];
      };
      restKeys.forEach(function (k) {
        running += grp.map[k].length;
        buf += dayBlock(k);
        bufN += grp.map[k].length;
        grp.map[k].forEach(function (it) { bufIds.push(it.id); });
        if (bufN >= 24) flush();
      });
      flush();
      html += '<div class="more-batch" data-batch></div>' +
        '<div class="show-more-row">' +
          '<button type="button" class="btn-show-more" data-show-more data-total="' + total + '">Show more ' + noun + 's <span class="show-more-meta">(' + firstN + ' of ' + total + ' shown)</span></button>' +
        '</div>';
    }
    if (noteN) {
      html += '<div class="day-group" data-day="off">' + renderDayHeader('off', noteN, 'team') +
        notes.map(function (n) { return renderRow(n, key); }).join('') + '</div>';
    }
    return { html: html, chunks: chunks, total: total, firstN: firstN };
  }

  function seasonBlocks(list, key) {
    return SEASON_ORDER.map(function (sk) {
      var lab = SEASON_LABEL[sk];
      var rows = list.filter(function (e) { return e.seasonKey === sk; });
      if (!rows.length) return '';
      return (
        '<div class="day-group season-group" data-season="' + h(lab) + '">' +
          '<div class="day-header season-header">' +
            '<div class="day-header-left"><div class="day-meta"><h2 class="day-weekday">' + h(lab) + '</h2></div></div>' +
            '<span class="day-count" data-noun="event">' + rows.length + ' ' + (rows.length === 1 ? 'event' : 'events') + '</span>' +
          '</div>' +
          rows.map(function (e) { return renderRow(e, key); }).join('') +
        '</div>'
      );
    }).join('');
  }

  // opts: { filtered: bool }. Returns { html, chunks, total, firstN }.
  function renderPanel(key, list, opts) {
    var filtered = Boolean(opts && opts.filtered);
    if (!list.length) {
      return { html: filtered || key === 'all' ? '' : emptyPanelHTML(key), chunks: [], total: 0, firstN: 0 };
    }
    if (page === 'concerts') {
      return dayLedger(list, key, 'show', filtered ? 40 : 16, null);
    }
    if (page === 'sports') {
      var games = list.filter(function (x) { return x.kind !== 'note'; });
      var notes = list.filter(function (x) { return x.kind === 'note'; });
      return dayLedger(games, key, 'game', key === 'later' ? (filtered ? 40 : 12) : 0, notes);
    }
    var html = seasonBlocks(list, key);
    return { html: html, chunks: [], total: list.length, firstN: list.length };
  }

  function renderFooterExtras() {
    var feed = SITE_BASE + CFG.icsFile;
    var webcal = feed.replace(/^https?:/, 'webcal:');
    var gcalSub = 'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent(webcal);

    var submitAndComments = '';
    if (page === 'concerts') {
      submitAndComments =
        '<section class="broadsheet-section signup" id="submit" hidden>' +
          '<h2 class="section-heading">Know a show we missed?</h2>' +
          '<p class="section-lead">Tell us about a concert or local event. We check every submission before it goes on the site.</p>' +
          '<p><a id="submit-link" class="btn-primary" href="#" target="_blank" rel="noopener">Submit an event</a></p>' +
        '</section>' +
        '<section class="broadsheet-section" id="comments" hidden>' +
          '<h2 class="section-heading">Comments</h2>' +
          '<div id="giscus"></div>' +
        '</section>';
    }

    return (
      '<section class="broadsheet-section subscribe-section" aria-labelledby="subscribe-heading">' +
        '<h2 class="section-heading" id="subscribe-heading">Stay in the Loop</h2>' +
        '<div class="utility-grid">' +
          '<div class="utility-panel signup">' +
            '<h3>' + h(CFG.subHeading) + '</h3>' +
            '<p>' + h(CFG.subCopy) + '</p>' +
            '<form class="inline-form" action="https://buttondown.com/api/emails/embed-subscribe/grhappenings" method="post" target="_blank">' +
              '<label class="sr-only" for="bd-email">Email address for weekly ' + h(CFG.noun1) + ' alerts</label>' +
              '<input type="email" id="bd-email" name="email" class="text-input" placeholder="Your email address" required>' +
              '<input type="hidden" name="tag" value="website">' +
              '<button type="submit" class="btn-primary">Sign up</button>' +
            '</form>' +
            '<p>You\'ll get one email a week. Unsubscribe anytime.</p>' +
            '<p class="mail-addr">The Canasta Club LLC · P.O. Box 140186 · Grand Rapids, MI 49504</p>' +
          '</div>' +
          '<div class="utility-panel">' +
            '<h3>' + h(CFG.calHeading) + '</h3>' +
            '<p>' + h(CFG.calCopy) + '</p>' +
            '<div class="cal-buttons">' +
              '<a id="sub-webcal" class="btn-primary" href="' + h(webcal) + '" aria-label="Apple / Outlook: subscribe to ' + h(CFG.noun) + ' in your calendar">Apple / Outlook</a>' +
              '<a id="sub-google" class="btn-quiet" href="' + h(gcalSub) + '" target="_blank" rel="noopener" aria-label="Google Calendar: subscribe to ' + h(CFG.noun) + '">Google Calendar</a>' +
            '</div>' +
            '<p>Or paste this address into your calendar app:<br><code id="sub-url" class="cal-code">' + h(feed) + '</code></p>' +
            (CFG.calNote ? '<p>' + h(CFG.calNote) + '</p>' : '') +
          '</div>' +
        '</div>' +
      '</section>' +
      submitAndComments +
      '<p class="picks-note">★ "I\'m going" and ♥ "Interested" picks are saved only in this browser. Picking one clears the other.</p>'
    );
  }

  // A listing with no usable link must not publish url '#' (top level, offers or organizer) in its structured data.
  function dropBadUrl(o) {
    if (!o || typeof o !== 'object') return o;
    if (o.url === '#') delete o.url;
    Object.keys(o).forEach(function (k) { if (o[k] && typeof o[k] === 'object') dropBadUrl(o[k]); });
    return o;
  }
  function injectEventJsonLd() {
    if (typeof GRICS === 'undefined' || typeof GRICS.eventLd !== 'function') return;
    var ld = null;
    if (page === 'concerts') {
      var BIO = (typeof BIOS !== 'undefined' && BIOS) || {};
      var V = (typeof VENUES !== 'undefined' && VENUES) || {};
      ld = MODEL.items.filter(function (it) { return ago(it.date) <= 0; }).map(function (it) {
        var c = it.raw;
        var addr = { '@type': 'PostalAddress', addressLocality: 'Grand Rapids', addressRegion: 'MI', addressCountry: 'US' };
        if (V[c.venue]) addr.streetAddress = V[c.venue];
        return dropBadUrl(Object.assign({
          '@context': 'https://schema.org',
          '@type': /^(Theater|Comedy|Musical|Live Show|Family Show)$/.test(c.genre) ? 'Event' : 'MusicEvent',
          name: c.artist,
          startDate: GRICS.startISO(c),
          eventStatus: 'https://schema.org/EventScheduled',
          eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
          location: { '@type': 'Place', name: c.venue, address: addr },
          performer: { '@type': 'PerformingGroup', name: c.artist },
          url: safeUrl(c.link)
        }, GRICS.eventLd(c, BIO[c.artist] && BIO[c.artist].text)));
      });
    } else if (page === 'sports') {
      var SBIO = (typeof SPORTS_BIOS !== 'undefined' && SPORTS_BIOS) || {};
      ld = MODEL.items.map(function (it) {
        var g = it.raw;
        return dropBadUrl(Object.assign({
          '@context': 'https://schema.org',
          '@type': 'SportsEvent',
          name: g.artist,
          startDate: GRICS.startISO(g),
          eventStatus: 'https://schema.org/EventScheduled',
          eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
          homeTeam: { '@type': 'SportsTeam', name: it.team },
          awayTeam: { '@type': 'SportsTeam', name: it.opponent },
          location: {
            '@type': 'Place',
            name: it.venue,
            address: { '@type': 'PostalAddress', addressLocality: 'Grand Rapids', addressRegion: 'MI', addressCountry: 'US' }
          },
          url: safeUrl(g.link)
        }, GRICS.eventLd(g, SBIO[it.team] && SBIO[it.team].text)));
      });
    }
    if (ld && ld.length) {
      var s = document.createElement('script');
      s.type = 'application/ld+json';
      s.textContent = JSON.stringify(ld);
      document.head.appendChild(s);
    }
  }

  function activateConfigExtras() {
    if (C.SUBMIT_FORM_URL) {
      var sub = document.getElementById('submit');
      var subLink = document.getElementById('submit-link');
      if (sub && subLink) {
        sub.hidden = false;
        subLink.href = safeUrl(C.SUBMIT_FORM_URL);
      }
    }
    var G = C.GISCUS || {};
    if (G.repo && G.repoId && G.category && G.categoryId) {
      var com = document.getElementById('comments');
      var box = document.getElementById('giscus');
      if (com && box) {
        com.hidden = false;
        var gs = document.createElement('script');
        gs.src = 'https://giscus.app/client.js';
        gs.async = true;
        gs.crossOrigin = 'anonymous';
        Object.entries({
          repo: G.repo,
          'repo-id': G.repoId,
          category: G.category,
          'category-id': G.categoryId,
          mapping: 'pathname',
          'reactions-enabled': '1',
          'input-position': 'top',
          theme: 'light',
          lang: 'en',
          loading: 'lazy'
        }).forEach(function (kv) { gs.setAttribute('data-' + kv[0], kv[1]); });
        box.appendChild(gs);
      }
    }
  }

  // Concerts-only strip. An empty or missing SPONSORS list draws nothing.
  // Featured names sort first and use the larger type. Placeholder names and
  // placeholder hosts are dropped so a fake sponsor cannot render.
  function sponsorTierRank(tier) {
    if (tier === 'featured') return 0;
    if (tier === 'community') return 1;
    return 2;
  }
  function sponsorList() {
    var raw = (typeof SPONSORS !== 'undefined' && SPONSORS && typeof SPONSORS.forEach === 'function') ? SPONSORS : [];
    var out = [];
    raw.forEach(function (s, i) {
      if (!s || typeof s !== 'object') return;
      var name = String(s.name == null ? '' : s.name).replace(/\s+/g, ' ').trim();
      var url = safeUrl(s.url);
      var tier = String(s.tier == null ? '' : s.tier).trim().toLowerCase();
      var host = '';
      if (!name || url === '#') return;
      if (tier !== 'featured' && tier !== 'community') return;
      if (/^your business name$/i.test(name)) return;
      try { host = new URL(url).hostname.replace(/^www\./i, '').toLowerCase(); } catch (e) { return; }
      if (host === 'example.com') return;
      out.push({ name: name, url: url, tier: tier, i: i });
    });
    out.sort(function (a, b) {
      return sponsorTierRank(a.tier) - sponsorTierRank(b.tier) || (a.i - b.i);
    });
    return out;
  }
  function sponsorCtaHTML() {
    return '<p class="sponsor-cta sponsor-cta-events"><a href="sponsors.html">' +
      '<span class="sponsor-cta-long">Support GR Happenings \u2014 become a sponsor</span>' +
      '<span class="sponsor-cta-short">Become a sponsor</span></a></p>';
  }
  function sponsorStripHTML() {
    var list, items;
    if (page !== 'concerts') return '';
    list = sponsorList();
    if (!list.length) return sponsorCtaHTML();
    items = list.map(function (s) {
      var cls = s.tier === 'featured' ? 'sponsor-featured' : 'sponsor-community';
      var kind = s.tier === 'featured' ? 'Featured sponsor' : 'Community sponsor';
      return '<li class="sponsor-tile"><a class="sponsor-link ' + cls + '" href="' + h(s.url) + '" rel="sponsored noopener">' +
        h(s.name) + '<span class="sr-only">, ' + kind + '</span></a><span class="sponsor-tag">Sponsor</span></li>';
    }).join('');
    return '<div class="sponsor-block" aria-labelledby="sponsor-strip-label">' +
      '<h2 class="sponsor-heading" id="sponsor-strip-label">Sponsors</h2>' +
      '<p class="sponsor-disclosure">Paid sponsorships. These businesses pay to be listed here. Sponsorship doesn\'t affect which events we list.</p>' +
      '<div class="sponsor-strip">' +
        '<ul class="sponsor-list">' + items + '</ul>' +
        '<a class="sponsor-become" href="sponsors.html">Become a sponsor</a>' +
      '</div>' +
    '</div>';
  }

  // ---- Mount everything into the page ----
  renderMasthead();

  var root = document.getElementById('app-root');
  if (root) {
    var ledgerBody = panelShells();

    root.innerHTML =
      ICON_SPRITE +
      '<div class="view" id="' + h(CFG.viewId) + '" data-view="' + h(page) + '" data-noun="' + h(CFG.noun) + '">' +
        renderCommandZone() +
        renderJustAnnounced() +
        renderChapterBar() +
        renderChipStrip() +
        renderTileBoard() +
        '<div class="phone-strip"></div>' +
        '<div class="applied-row" hidden aria-live="polite"></div>' +
        '<section class="ledger" id="listings" aria-label="' + h(CFG.listingsAria) + '" tabindex="-1">' +
          sponsorStripHTML() +
          ledgerBody +
          '<div class="empty-box" data-filter-empty hidden>' +
            '<p>' + h(CFG.emptyFilterTitle) + '</p>' +
            '<p>' + h(CFG.emptyFilterSub) + '</p>' +
          '</div>' +
        '</section>' +
        renderFooterExtras() +
      '</div>';
  }

  // Update footer #updated line
  var footUpd = document.getElementById('updated');
  if (footUpd) footUpd.textContent = MODEL.updatedText;

  // Apply ?q= query string if present
  var qEl = document.getElementById('f-q');
  if (qEl && qs.get('q')) qEl.value = qs.get('q');

  activateConfigExtras();
  injectEventJsonLd();

  // Export model and helpers for grh-ui.js
  window.GRH_DATA = {
    page: page,
    today: today,
    defaultWeek: MODEL.defaultWeek,
    siteUrl: PAGE_URL,
    eventUrl: eventUrl,
    icsFile: CFG.icsFile,
    noun: CFG.noun,
    noun1: CFG.noun1,
    subtitle: CFG.subtitle,
    heroWord: CFG.heroWord,
    itemsById: MODEL.itemsById,
    rows: MODEL.items.concat(MODEL.notes),
    renderPanel: renderPanel,
    panelId: panelId,
    panelKeys: PANEL_KEYS,
    weekCounts: MODEL.weekCounts,
    weeks: WEEKS,
    h: h,
    safeUrl: safeUrl,
    safeSource: safeSource,
    fmtShortWd: fmtShortWd,
    fmtLongDate: fmtLongDate,
    whenLine: whenLine,
    addD: addD,
    addMonths: addMonths,
    ftcHTML: ftcHTML
  };
})();
