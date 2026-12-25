// Grand Rapids Happenings — Classes & Creative Studios page
(function () {
  'use strict';

  var groups = typeof CLASSES_GROUPS !== 'undefined' ? CLASSES_GROUPS : [];
  var studios = typeof CLASSES_STUDIOS !== 'undefined' ? CLASSES_STUDIOS : [];
  var monitored = typeof CLASSES_MONITORED_SOURCES !== 'undefined' ? CLASSES_MONITORED_SOURCES : [];

  var VER = '';
  var cssLink = document.querySelector('link[rel="stylesheet"][href*="grh.css"]');
  if (cssLink) {
    var m = (cssLink.getAttribute('href') || '').match(/[?&]v=([^&]+)/);
    if (m) VER = '?v=' + m[1];
  }

  function h(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtLongDate(d) {
    try {
      return new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric'
      }).format(d);
    } catch (_) {
      return d.toDateString();
    }
  }

  function safeUrl(u) {
    return typeof u === 'string' && /^https:\/\//i.test(u.trim()) ? u.trim() : '';
  }

  var state = { cat: 'all', q: '' };
  try {
    var sp = new URLSearchParams(location.search);
    var catParam = (sp.get('cat') || '').trim().toLowerCase();
    if (catParam && groups.some(function (g) { return g.id === catParam; })) state.cat = catParam;
    var qParam = (sp.get('q') || '').trim();
    if (qParam) state.q = qParam;
  } catch (_) {}

  function matches(studio) {
    if (state.cat !== 'all' && studio.group !== state.cat) return false;
    if (!state.q) return true;
    var needle = state.q.toLowerCase();
    var hay = (
      (studio.name || '') + ' ' +
      (studio.area || '') + ' ' +
      (studio.offerings || '') + ' ' +
      (studio.note || '')
    ).toLowerCase();
    return hay.indexOf(needle) !== -1;
  }

  function renderMasthead() {
    var header = document.querySelector('header.masthead');
    if (!header) return;
    var today = new Date();
    var liveLine = studios.length + ' creative studios & art organizations · ' + groups.length + ' categories';
    header.innerHTML =
      '<div class="wrap mast-inner">' +
        '<div class="mast-top">' +
          '<p class="mast-kicker reveal">West Michigan · Concerts · Sports · Craft Shows · Classes · Seasonal</p>' +
          '<a class="hdr-submit hdr-submit-top" href="submit.html" aria-label="+ Submit an event"><span aria-hidden="true">+ Submit</span></a>' +
        '</div>' +
        '<div class="mast-hero">' +
          '<div class="mast-type">' +
            '<h1 class="mast-title reveal reveal-2"><span class="mast-line">Grand Rapids</span><span class="mast-line mast-line-2">Happenings</span></h1>' +
            '<p class="mast-sub-row reveal reveal-3"><span class="mast-subtitle" id="mast-subtitle">Classes &amp; creative studios</span><span class="mast-edition">' + h(fmtLongDate(today)) + '</span></p>' +
            '<p class="hero-live" id="hero-live">' + h(liveLine) + '</p>' +
          '</div>' +
          '<figure class="city-plate" aria-hidden="true">' +
            '<img src="assets/brand/cityscape.png' + h(VER) + '" width="403" height="310" alt="">' +
          '</figure>' +
        '</div>' +
        '<nav class="section-nav rule-reveal" aria-label="Section">' +
          '<a href="index.html' + h(VER) + '">Concerts</a>' +
          '<a href="sports.html' + h(VER) + '">Sports</a>' +
          '<a href="craft-shows.html' + h(VER) + '">Craft Shows</a>' +
          '<a href="classes.html' + h(VER) + '" aria-current="page">Classes</a>' +
          '<a href="seasonal.html' + h(VER) + '">Seasonal</a>' +
          '<a href="app.html' + h(VER) + '">App</a>' +
          '<a class="hdr-submit" href="submit.html">+ Submit an event</a>' +
          '<button type="button" class="nav-account" id="nav-account">Sign in</button>' +
        '</nav>' +
        '<div class="hdr-submit-row"><a class="hdr-submit" href="submit.html">+ Submit an event</a></div>' +
      '</div>';
  }

  function buildShell() {
    var root = document.getElementById('app-root');
    if (!root) return;

    var counts = {};
    studios.forEach(function (s) { counts[s.group] = (counts[s.group] || 0) + 1; });

    var pillsHtml =
      '<button type="button" class="gchip" data-cat="all" aria-pressed="' + (state.cat === 'all' ? 'true' : 'false') + '">All (' + studios.length + ')</button>' +
      groups.map(function (g) {
        var c = counts[g.id] || 0;
        var active = state.cat === g.id ? 'true' : 'false';
        return '<button type="button" class="gchip" data-cat="' + h(g.id) + '" aria-pressed="' + active + '">' + h(g.label) + ' (' + c + ')</button>';
      }).join('');

    var monitoredHtml = monitored.map(function (src) {
      return '<li>' + h(src) + '</li>';
    }).join('');

    root.innerHTML =
      '<div id="view-classes">' +
        '<section class="classes-intro" aria-labelledby="classes-heading">' +
          '<h2 id="classes-heading">Classes &amp; Creative Studios</h2>' +
          '<p>Hands-on painting, pottery, woodworking, glassblowing, fiber arts, candle making, and community workshops around Grand Rapids — directory + rotating workshop guide.</p>' +
        '</section>' +
        '<section id="filters" class="classes-filters" aria-label="Filter creative studios">' +
          '<div class="area-row" role="group" aria-label="Studio category">' +
            '<div class="area-scroll">' + pillsHtml + '</div>' +
          '</div>' +
          '<div class="search-row">' +
            '<div class="search-wrap">' +
              '<label class="sr-only" for="q-classes">Search studios, neighborhoods, or crafts</label>' +
              '<input id="q-classes" type="search" value="' + h(state.q) + '" placeholder="Search studio, neighborhood, or craft…" autocomplete="off">' +
              '<button type="button" id="q-clear" class="clear-btn" aria-label="Clear search"' + (state.q ? '' : ' hidden') + '>×</button>' +
            '</div>' +
            '<span class="results-count" id="results-count" role="status" aria-live="polite"></span>' +
          '</div>' +
        '</section>' +
        '<div id="listings"></div>' +
        '<section class="monitor-card" aria-labelledby="monitor-heading">' +
          '<h2 id="monitor-heading">More Seasonal &amp; Rotating Sources We Monitor (' + monitored.length + ')</h2>' +
          '<ul class="monitor-list">' + monitoredHtml + '</ul>' +
          '<p>Rotating seasonal offerings: wreath making, terrariums, basket weaving, flower arranging, mosaic art, and seasonal decorating.</p>' +
        '</section>' +
        '<section class="suggest-studio-cta" aria-label="Suggest a studio">' +
          '<div class="suggest-studio-copy">' +
            '<h2>Know a local studio or art space?</h2>' +
            '<p>Send us West Michigan workshops, makerspaces, or studio classes and we will verify their page and add them.</p>' +
          '</div>' +
          '<a class="btn-buy suggest-studio-btn" href="submit.html">Know a local studio? Suggest one</a>' +
        '</section>' +
      '</div>';
  }

  function renderListings() {
    var listings = document.getElementById('listings');
    var countEl = document.getElementById('results-count');
    if (!listings) return;

    var matched = studios.filter(matches);
    if (countEl) {
      countEl.textContent = 'Showing ' + matched.length + (matched.length === 1 ? ' studio' : ' studios & art organizations');
    }

    if (!matched.length) {
      listings.innerHTML =
        '<section class="studio-empty" aria-live="polite">' +
          '<h3>No matching studios found</h3>' +
          '<p>Try a different keyword or switch back to all categories.</p>' +
          '<button type="button" class="btn-buy" id="classes-reset">Show all ' + studios.length + ' studios</button>' +
        '</section>';
      var resetBtn = document.getElementById('classes-reset');
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          state.cat = 'all';
          state.q = '';
          syncControls();
          renderListings();
        });
      }
      return;
    }

    var sectionsHtml = groups.map(function (g) {
      var items = matched.filter(function (s) { return s.group === g.id; });
      if (!items.length) return '';
      var countLabel = items.length + (items.length === 1 ? ' studio' : ' studios') + (g.note ? ' · ' + g.note : '');
      var cardsHtml = items.map(function (s) {
        var href = safeUrl(s.url);
        var noteHtml = s.note ? '<p class="studio-note">' + h(s.note) + '</p>' : '';
        var ctaHtml = href
          ? '<a class="btn-buy studio-cta" href="' + h(href) + '" target="_blank" rel="noopener noreferrer" aria-label="Classes &amp; Schedule for ' + h(s.name) + ' (opens in new tab)">Classes &amp; Schedule <span aria-hidden="true">↗</span></a>'
          : '<span class="studio-cta-pending">Schedule link coming soon</span>';
        return (
          '<article class="studio-card" data-group="' + h(s.group) + '" data-id="' + h(s.id) + '">' +
            '<p class="studio-kicker"><span class="kicker-tag">' + h(s.area) + '</span></p>' +
            '<h3 class="studio-name">' + h(s.name) + '</h3>' +
            '<p class="studio-offer">' + h(s.offerings) + '</p>' +
            noteHtml +
            ctaHtml +
          '</article>'
        );
      }).join('');

      return (
        '<section class="studio-group" data-group="' + h(g.id) + '" aria-labelledby="group-' + h(g.id) + '">' +
          '<header class="day-header season-header">' +
            '<div class="day-header-left">' +
              '<h3 class="day-weekday" id="group-' + h(g.id) + '">' + h(g.fullLabel) + '</h3>' +
            '</div>' +
            '<div class="day-meta"><span class="day-count">' + h(countLabel) + '</span></div>' +
          '</header>' +
          '<div class="studio-grid">' + cardsHtml + '</div>' +
        '</section>'
      );
    }).join('');

    listings.innerHTML = sectionsHtml;
  }

  function syncControls() {
    var chips = document.querySelectorAll('.classes-filters .gchip');
    chips.forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-cat') === state.cat ? 'true' : 'false');
    });
    var qEl = document.getElementById('q-classes');
    if (qEl && qEl.value !== state.q) qEl.value = state.q;
    var clearBtn = document.getElementById('q-clear');
    if (clearBtn) clearBtn.hidden = !state.q;
  }

  function bindEvents() {
    var chips = document.querySelectorAll('.classes-filters .gchip');
    chips.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.cat = btn.getAttribute('data-cat') || 'all';
        syncControls();
        renderListings();
      });
    });

    var qEl = document.getElementById('q-classes');
    var clearBtn = document.getElementById('q-clear');
    if (qEl) {
      qEl.addEventListener('input', function () {
        state.q = qEl.value.trim();
        if (clearBtn) clearBtn.hidden = !state.q;
        renderListings();
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        state.q = '';
        if (qEl) { qEl.value = ''; qEl.focus(); }
        clearBtn.hidden = true;
        renderListings();
      });
    }
  }

  renderMasthead();
  buildShell();
  syncControls();
  renderListings();
  bindEvents();
})();
