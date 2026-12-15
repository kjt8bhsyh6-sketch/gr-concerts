// grh-render.js: what gets drawn, escaping, link safety, counts, and on-demand panels.
// Uses small made-up listings (scripts/grh-page-env.js); no network. Run: node scripts/test-grh-render.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadPage, concert } = require('./grh-page-env.js');

const count = (s, re) => (s.match(re) || []).length;

test('first paint draws no listing rows; panels are empty shells', () => {
  const r = loadPage({ page: 'concerts', concerts: [concert({}), concert({ artist: 'B', date: '2026-12-11' })] });
  const html = r.els.root.innerHTML;
  assert.equal(count(html, /<article /g), 0);
  assert.equal(count(html, /class="week-panel"/g), 3);
});

test('result count is spoken from a live region outside the chapter bar', () => {
  const html = loadPage({ page: 'concerts', concerts: [concert({})] }).els.root.innerHTML;
  assert.match(html, /<p class="sr-only" id="result-live" role="status" aria-live="polite" aria-atomic="true">/);
  const bar = html.slice(html.indexOf('chapter-bar'), html.indexOf('id="result-live"'));
  assert.doesNotMatch(bar, /aria-live/);
  assert.ok(html.indexOf('id="result-live"') > html.indexOf('id="result-count"'));
});

test('titles and venues are escaped, never raw HTML', () => {
  const evil = '<img src=x onerror=alert(1)> "q" & more';
  const r = loadPage({ page: 'concerts', concerts: [concert({ artist: evil, venue: 'Bar "X" <b>' })] });
  const p = r.data.renderPanel('this', r.data.rows, {});
  assert.doesNotMatch(p.html, /<img src=x/);
  assert.doesNotMatch(p.html, /<b>/);
  assert.match(p.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(p.html, /data-venue="Bar &quot;X&quot; &lt;b&gt;"/);
});

test('safeUrl keeps plain http(s) links and rejects everything else', () => {
  const { safeUrl, safeSource } = loadPage({ page: 'concerts' }).data;
  assert.equal(safeUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(safeUrl('  http://example.com/x  '), 'http://example.com/x');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.test', 'https://a.test/x y', 'https://a.test/x\r\nURL:evil', '', null, undefined]) {
    assert.equal(safeUrl(bad), '#', String(bad));
    assert.equal(safeSource(bad), '', String(bad));
  }
});

test('a listing with no usable link shows no Tickets button and no # link', () => {
  const r = loadPage({ page: 'concerts', concerts: [
    concert({ artist: 'Good', link: 'https://example.com/good' }),
    concert({ artist: 'Bad', link: 'javascript:alert(1)', date: '2026-12-11' }),
    concert({ artist: 'Gone', link: '', date: '2026-12-12' })
  ] });
  const html = r.data.renderPanel('this', r.data.rows, {}).html;
  assert.equal(count(html, /class="btn-primary primary"/g), 1);
  assert.doesNotMatch(html, /href="#"/);
  assert.match(html, /href="https:\/\/example\.com\/good"/);
  const bad = r.data.rows.find((x) => x.title === 'Bad');
  assert.equal(bad.ticket.ok, false);
});

test('structured data carries no url for a listing with a bad link', () => {
  const r = loadPage({ page: 'concerts', concerts: [concert({ artist: 'Bad', link: 'javascript:alert(1)' })] });
  const text = r.ld.map((n) => n.textContent).join('');
  assert.doesNotMatch(text, /javascript:/);
  assert.doesNotMatch(text, /"url":"#"/);
});

test('summary lookup ignores case, accents, dashes and punctuation but never guesses wording', () => {
  const summaries = { concerts: { 'WICKED: Live! – Café Tour': 'Exact line.' }, patterns: [], genres: { Rock: 'Genre line.' } };
  const run = (artist) => loadPage({ page: 'concerts', concerts: [concert({ artist })], summaries }).data.rows[0].summary;
  assert.equal(run('Wicked live cafe tour'), 'Exact line.');
  assert.equal(run('wicked — live — cafe tour'), 'Exact line.');
  assert.notEqual(run('Wicked: The Musical'), 'Exact line.');
});

test('week counts equal the listings in each window', () => {
  const r = loadPage({ page: 'concerts', concerts: [
    concert({ date: '2026-12-08' }), concert({ artist: 'B', date: '2026-12-09' }),
    concert({ artist: 'C', date: '2026-12-15', week: 'next' }),
    concert({ artist: 'D', date: '2027-01-20', week: 'later' }), concert({ artist: 'E', date: '2027-02-02', week: 'later' }), concert({ artist: 'F', date: '2027-02-03', week: 'later' })
  ] });
  assert.deepEqual({ ...r.data.weekCounts }, { this: 2, next: 1, later: 3 });
  assert.equal(r.data.rows.length, 6);
  // past shows are dropped from every count
  const old = loadPage({ page: 'concerts', concerts: [concert({ date: '2026-11-01' }), concert({ artist: 'B', date: '2026-12-09' })] });
  assert.equal(old.data.rows.length, 1);
});

test('a long window is drawn in chunks and every listing is reachable', () => {
  const many = [];
  for (let i = 0; i < 60; i++) {
    const day = String(1 + (i % 28)).padStart(2, '0');
    many.push(concert({ artist: 'Act ' + i, week: 'later', date: (i < 28 ? '2027-02-' : '2027-03-') + day }));
  }
  const r = loadPage({ page: 'concerts', concerts: many });
  const list = r.data.rows.filter((x) => x.wk === 'later');
  assert.equal(list.length, 60);
  const p = r.data.renderPanel('later', list, {});
  const first = count(p.html, /<article /g);
  assert.ok(first >= 16 && first < 60, 'first batch is bounded: ' + first);
  assert.ok(p.chunks.length > 0);
  const rest = p.chunks.reduce((n, c) => n + count(c.html, /<article /g), 0);
  assert.equal(first + rest, 60);
  assert.equal(p.total, 60);
  assert.match(p.html, /data-total="60"/);
  assert.equal(p.chunks[p.chunks.length - 1].through, 60);
  // a filtered window gets a larger first batch but is still counted truthfully
  const f = r.data.renderPanel('later', list.slice(0, 10), { filtered: true });
  assert.equal(count(f.html, /<article /g), 10);
  assert.equal(f.chunks.length, 0);
});

test('an empty window says so, and an empty filtered window draws nothing', () => {
  const r = loadPage({ page: 'concerts', concerts: [concert({})] });
  assert.match(r.data.renderPanel('next', [], {}).html, /No shows next week\./);
  assert.equal(r.data.renderPanel('next', [], { filtered: true }).html, '');
});

test('seasonal events are grouped by season and keep their counts', () => {
  const r = loadPage({ page: 'seasonal', seasonal: [
    { type: 'Holiday', name: 'Lights', location: 'Park', when: 'Dec 1-31', sort: '2026-12-01', end: '2026-12-31', link: 'https://example.com/l' },
    { type: 'Market', name: 'Spring Fair', location: 'Hall', when: 'Apr 10', sort: '2027-04-10', link: 'https://example.com/s' }
  ] });
  const all = r.data.rows;
  assert.equal(all.length, 2);
  const p = r.data.renderPanel('all', all, {});
  assert.equal(count(p.html, /<article /g), 2);
  assert.match(p.html, /class="day-group season-group"/);
  assert.equal(p.total, 2);
});

test('chip strip renders scroll arrows, resolving aria-controls, and page-specific phone hints', () => {
  const pages = [
    {
      noun: 'genres',
      html: loadPage({ page: 'concerts', concerts: [concert({})] }).els.root.innerHTML
    },
    {
      noun: 'teams',
      html: loadPage({
        page: 'sports',
        games: [{ team: 'Grand Rapids Griffins', opponent: 'Chicago Wolves', date: '2026-12-10', time: '7:00 PM', venue: 'Van Andel Arena', link: 'https://example.com/g' }]
      }).els.root.innerHTML
    },
    {
      noun: 'types',
      html: loadPage({
        page: 'seasonal',
        seasonal: [{ type: 'Holiday', name: 'Lights', location: 'Park', when: 'Dec 1-31', sort: '2026-12-01', end: '2026-12-31', link: 'https://example.com/l' }]
      }).els.root.innerHTML
    }
  ];
  const ids = new Set();
  for (const p of pages) {
    const idMatch = p.html.match(/<div class="chip-strip" id="([^"]+)"/);
    assert.ok(idMatch, 'chip-strip has id for ' + p.noun);
    const stripId = idMatch[1];
    ids.add(stripId);
    assert.match(p.html, /<div class="cs-block"><div class="cs-row at-start">/);
    assert.match(
      p.html,
      new RegExp('<button type="button" class="cs-arrow cs-prev" disabled aria-disabled="true" aria-label="Show earlier ' + p.noun + '" aria-controls="' + stripId + '"><svg ')
    );
    assert.match(
      p.html,
      new RegExp('<button type="button" class="cs-arrow cs-next" aria-label="Show more ' + p.noun + '" aria-controls="' + stripId + '"><svg ')
    );
    assert.match(
      p.html,
      new RegExp('<p class="cs-hint">Swipe sideways for more ' + p.noun + ' <span aria-hidden="true">›</span></p>')
    );
  }
  assert.equal(ids.size, 3);
});

test('listing rows render the six compact actions in order with no More menu', () => {
  const r = loadPage({ page: 'concerts', concerts: [concert({ artist: 'The Band', venue: 'The Intersection' })] });
  const html = r.data.renderPanel('this', r.data.rows, {}).html;
  assert.doesNotMatch(html, /more-menu|more-popover|menu-item/);
  assert.ok(html.indexOf('class="qa-row"') > html.indexOf('class="show-actions"'));
  assert.ok(html.indexOf('class="qa-row"') < html.indexOf('class="liner-note"'));

  const qaBtns = [...html.matchAll(/<button[^>]*class="qa[^"]*"[^>]*aria-label="([^"]+)"[^>]*>[\s\S]*?<span class="qa-label">([^<]+)<\/span>[\s\S]*?<\/button>/g)];
  assert.deepEqual(qaBtns.map((m) => m[2]), ['Details', 'Going', 'Interested', 'Share', 'Calendar', 'Map']);
  for (const m of qaBtns) {
    assert.ok(m[1].startsWith(m[2]), `aria-label "${m[1]}" should start with visible "${m[2]}"`);
  }

  for (const kind of ['cal', 'map']) {
    const trig = html.match(new RegExp('data-qa-trigger="' + kind + '" aria-expanded="false" aria-controls="([^"]+)"'));
    assert.ok(trig, kind + ' trigger has aria-expanded="false" and aria-controls');
    assert.match(html, new RegExp('<div class="qa-pop" id="' + trig[1] + '" role="group"[^>]*data-lazy-pop="' + kind + '"[^>]* hidden></div>'));
  }

  // Details & bio when bios exist vs Details when no bio exists
  const sp = loadPage({
    page: 'sports',
    games: [
      { team: 'Grand Rapids Griffins', opponent: 'Chicago Wolves', date: '2026-12-10', time: '7:00 PM', venue: 'Van Andel Arena', link: 'https://example.com/g1' },
      { team: 'West Michigan Whitecaps', opponent: 'Lansing Lugnuts', date: '2026-12-11', time: '7:00 PM', venue: 'LMCU Ballpark', link: 'https://example.com/g2' }
    ],
    sportsBios: { 'Grand Rapids Griffins': { text: 'AHL hockey in GR.', source: 'https://griffinshockey.com/' } }
  });
  const spHtml = sp.data.renderPanel('this', sp.data.rows, {}).html;
  assert.match(spHtml, /class="qa qa-details"[^>]*aria-label="Details &amp; bio for Grand Rapids Griffins vs\. Chicago Wolves"[^>]*>[\s\S]*?<span class="qa-label">Details &amp; bio<\/span>/);
  assert.match(spHtml, /class="qa qa-details"[^>]*aria-label="Details for West Michigan Whitecaps vs\. Lansing Lugnuts"[^>]*>[\s\S]*?<span class="qa-label">Details<\/span>/);
});

test('off-season notes only get Details + Share and venue-less listings omit Map', () => {
  const sp = loadPage({ page: 'sports', games: [] });
  const noteItem = {
    id: 'note-whitecaps',
    kind: 'note',
    wk: 'later',
    date: '',
    end: '',
    endDate: '',
    day: 'off',
    time: '',
    title: 'West Michigan Whitecaps',
    aname: 'West Michigan Whitecaps',
    team: 'West Michigan Whitecaps',
    venue: 'LMCU Ballpark',
    sport: 'Baseball',
    noteText: 'Back in April.',
    ticket: { ok: true, href: 'https://example.com/caps', affiliate: false },
    ticketLabel: 'Season info',
    isNew: false,
    added: '',
    bios: [{ title: 'West Michigan Whitecaps', text: 'High-A baseball.', source: '' }],
    tags: ['Baseball', 'Off-season'],
    facts: [['Season', 'Off-season']],
    summary: ''
  };
  const noteHtml = sp.data.renderPanel('later', [noteItem], {}).html;
  const noteLabels = [...noteHtml.matchAll(/<span class="qa-label">([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(noteLabels, ['Details &amp; bio', 'Share']);
  assert.doesNotMatch(noteHtml, /data-pick=|data-qa-trigger="cal"|data-qa-trigger="map"/);

  const noVenue = loadPage({ page: 'concerts', concerts: [concert({ artist: 'Pop-up Set', venue: '' })] });
  const nvHtml = noVenue.data.renderPanel('this', noVenue.data.rows, {}).html;
  const nvLabels = [...nvHtml.matchAll(/<span class="qa-label">([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(nvLabels, ['Details', 'Going', 'Interested', 'Share', 'Calendar']);
  assert.doesNotMatch(nvHtml, /data-qa-trigger="map"/);
});

test('Just Announced summary shows star SVG, N new badge, no emoji, and aria-expanded="false"', () => {
  const oneHtml = loadPage({
    page: 'concerts',
    concerts: [concert({ artist: 'Fresh Act', added: '2026-12-07' })]
  }).els.root.innerHTML;
  assert.match(oneHtml, /<details class="just-box ja-a" id="just"><summary aria-expanded="false">/);
  assert.match(oneHtml, /<svg class="ja-spark"[^>]*aria-hidden="true"/);
  assert.match(oneHtml, /<span class="ja-badge just-count">1 new<\/span>/);
  assert.match(oneHtml, /See what's new/);
  assert.match(oneHtml, /Hide list/);
  assert.doesNotMatch(oneHtml, /🆕/);

  const many = Array.from({ length: 9 }, (_, i) =>
    concert({ artist: 'New Act ' + i, date: '2026-12-' + String(10 + i).padStart(2, '0'), added: '2026-12-07' })
  );
  const eightHtml = loadPage({ page: 'concerts', concerts: many }).els.root.innerHTML;
  assert.match(eightHtml, /<span class="ja-badge just-count">8 new<\/span>/);
  assert.doesNotMatch(eightHtml, /🆕/);
});

test('pressed Going/Interested change the visible label and icon, and aria-pressed stays', () => {
  const r = loadPage({ page: 'concerts', concerts: [concert({ artist: 'The Band' })] });
  r.ctx.Marks = { state: () => 'going', cardClass: () => '' };
  const on = r.data.renderPanel('this', r.data.rows, {}).html;
  assert.match(on, /data-pick="going"[^>]*aria-pressed="true"[^>]*aria-label="Going \u2713: The Band"[^>]*><svg class="qa-ico" aria-hidden="true"><use href="#grh-qa-star-fill"\/><\/svg><span class="qa-label">Going \u2713<\/span>/);
  assert.match(on, /data-pick="interested"[^>]*aria-pressed="false"[^>]*aria-label="Interested: The Band"[^>]*><svg class="qa-ico" aria-hidden="true"><use href="#grh-qa-heart"\/><\/svg><span class="qa-label">Interested<\/span>/);
  r.ctx.Marks = { state: () => 'interested', cardClass: () => '' };
  const oi = r.data.renderPanel('this', r.data.rows, {}).html;
  assert.match(oi, /data-pick="interested"[^>]*aria-pressed="true"[^>]*aria-label="Interested \u2713: The Band"[^>]*><svg class="qa-ico" aria-hidden="true"><use href="#grh-qa-heart-fill"\/><\/svg><span class="qa-label">Interested \u2713<\/span>/);
  assert.match(oi, /<span class="qa-label">Going<\/span>/);
});

test('action-row icons come from one inline symbol sprite per page, not repeated inline SVGs', () => {
  for (const page of ['concerts', 'sports', 'seasonal']) {
    const r = loadPage({ page, concerts: [concert({})] });
    const root = r.els.root.innerHTML;
    assert.equal((root.match(/class="grh-sprite"/g) || []).length, 1, page + ' has one sprite');
    for (const id of ['info', 'star', 'heart', 'share', 'cal', 'map', 'chev', 'star-fill', 'heart-fill']) {
      assert.equal((root.match(new RegExp('id="grh-qa-' + id + '"', 'g')) || []).length, 1, page + ' sprite defines ' + id);
    }
    const panel = r.data.renderPanel('this', r.data.rows, {}).html;
    assert.doesNotMatch(panel, /<svg[^>]*>(?:(?!<\/svg>)[\s\S])*<(?:path|circle|rect)\b/, page + ' rows carry no inline icon shapes');
    for (const m of panel.matchAll(/<use href="#(grh-qa-[a-z-]+)"/g)) assert.ok(root.includes('id="' + m[1] + '"'), 'use target exists: ' + m[1]);
  }
});

test('an empty sponsor list draws the events-list call to action, not a sponsor strip', () => {
  const concerts = loadPage({ page: 'concerts', concerts: [concert({})] }).els.root.innerHTML;
  assert.equal((concerts.match(/sponsor-block|sponsor-strip|Paid sponsorships/g) || []).length, 0);
  assert.match(concerts, /<p class="sponsor-cta sponsor-cta-events"><a href="sponsors\.html"><span class="sponsor-cta-long">Support GR Happenings \u2014 become a sponsor<\/span><span class="sponsor-cta-short">Become a sponsor<\/span><\/a><\/p>/);
  assert.equal((concerts.match(/class="sponsor-cta sponsor-cta-events"/g) || []).length, 1);
  assert.doesNotMatch(concerts, /sponsor-cta-hero|cta=hero/);
  assert.doesNotMatch(concerts, /sponsor-cta[^>]*target=/);
  const ctaAt = concerts.indexOf('class="sponsor-cta');
  assert.ok(concerts.indexOf('id="listings"') < ctaAt && ctaAt < concerts.indexOf('class="week-panel"'));
  assert.doesNotMatch(concerts, /Your Business Name|example\.com/);
  const sports = loadPage({
    page: 'sports',
    games: [{ team: 'Grand Rapids Griffins', opponent: 'Chicago Wolves', date: '2026-12-10', time: '7:00 PM', venue: 'Van Andel Arena', link: 'https://example.com/g' }],
    sponsors: [{ name: 'Real Co', url: 'https://realco.test/', tier: 'featured' }]
  }).els.root.innerHTML;
  assert.doesNotMatch(sports, /sponsor-strip|sponsor-cta/);
});

test('one real sponsor renders in the concerts list, and a placeholder does not', () => {
  const html = loadPage({
    page: 'concerts',
    concerts: [concert({})],
    sponsors: [{ name: 'Real Co', url: 'https://realco.test/night', tier: 'community' }]
  }).els.root.innerHTML;
  const stripAt = html.indexOf('class="sponsor-strip"');
  const dayAt = html.indexOf('class="day-header"');
  assert.ok(stripAt > 0 && html.indexOf('id="listings"') < stripAt);
  assert.equal(dayAt, -1, 'day headers are drawn later, inside a week panel');
  assert.ok(html.indexOf('id="listings"') < stripAt && stripAt < html.indexOf('class="week-panel"'));
  assert.match(html, /<h2 class="sponsor-heading" id="sponsor-strip-label">Sponsors<\/h2>/);
  assert.match(html, /Paid sponsorships\. These businesses pay to be listed here\. Sponsorship doesn't affect which events we list\./);
  assert.match(html, /<a class="sponsor-link sponsor-community" href="https:\/\/realco\.test\/night" rel="sponsored noopener">Real Co<span class="sr-only">, Community sponsor<\/span><\/a><span class="sponsor-tag">Sponsor<\/span>/);
  assert.match(html, /<a class="sponsor-become" href="sponsors\.html">Become a sponsor<\/a>/);
  assert.doesNotMatch(html, /sponsor-cta/);
  assert.doesNotMatch(html, /sponsor-link[^>]*target=/);
  assert.doesNotMatch(html, /Your Business Name|example\.com/);
});

test('a sponsor name and url with HTML are escaped', () => {
  const html = loadPage({
    page: 'concerts',
    concerts: [concert({})],
    sponsors: [{ name: '<img src=x onerror=alert(1)> & "q"', url: 'https://evil.test/?q=<script>', tier: 'community' }]
  }).els.root.innerHTML;
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;q&quot;/);
  assert.match(html, /href="https:\/\/evil\.test\/\?q=&lt;script&gt;"/);
  assert.doesNotMatch(html, /<aside/);
});

test('community written before featured still renders featured first and larger', () => {
  const html = loadPage({
    page: 'concerts',
    concerts: [concert({})],
    sponsors: [
      { name: 'Community First', url: 'https://community.test/a', tier: 'community' },
      { name: 'Featured Second', url: 'https://featured.test/b', tier: 'featured' }
    ]
  }).els.root.innerHTML;
  const links = [...html.matchAll(/class="sponsor-link (sponsor-featured|sponsor-community)" href="[^"]+" rel="sponsored noopener">([^<]+)/g)];
  assert.deepEqual(links.map((m) => m[1] + ' ' + m[2]), [
    'sponsor-featured Featured Second',
    'sponsor-community Community First'
  ]);
  const css = fs.readFileSync(path.join(__dirname, '..', 'grh.css'), 'utf8');
  const feat = css.match(/\.sponsor-featured \{ font-size: ([^;]+);/);
  const comm = css.match(/\.sponsor-community \{ font-size: ([^;]+);/);
  assert.ok(feat && comm);
  assert.ok(parseFloat(feat[1]) > parseFloat(comm[1]));
});

test('featured sponsors sort first and use the larger name; placeholders are dropped', () => {
  const html = loadPage({
    page: 'concerts',
    concerts: [concert({})],
    sponsors: [
      { name: 'Community Co', url: 'https://community.test/', tier: 'community' },
      { name: 'Your Business Name', url: 'https://real.test/', tier: 'featured' },
      { name: 'Featured Co', url: 'https://example.com/', tier: 'featured' },
      { name: 'Featured Real', url: 'https://featured.test/a', tier: 'featured' },
      { name: 'Second Community', url: 'https://second.test/', tier: 'community' },
      { name: 'Nope', url: 'javascript:alert(1)', tier: 'community' }
    ]
  }).els.root.innerHTML;
  const names = [...html.matchAll(/class="sponsor-link ([^"]+)" href="([^"]+)"[^>]*>([^<]+)/g)].map((m) => m[1] + ' ' + m[3]);
  assert.deepEqual(names, ['sponsor-featured Featured Real', 'sponsor-community Community Co', 'sponsor-community Second Community']);
  assert.doesNotMatch(html, /Your Business Name|example\.com|javascript:/);
});

test('a listing with a bio but no summary line shows a one-line teaser of the bio; no duplicate lines', () => {
  const longBio = 'The Griffins are the AHL team of Grand Rapids. ' + 'They play home games at Van Andel Arena and have for many seasons. '.repeat(6);
  const games = [
    { team: 'Grand Rapids Griffins', opponent: 'Chicago Wolves', date: '2026-12-10', time: '7:00 PM', venue: 'Van Andel Arena', link: 'https://example.com/g1' },
    { team: 'West Michigan Whitecaps', opponent: 'Lansing Lugnuts', date: '2026-12-11', time: '7:00 PM', venue: 'LMCU Ballpark', link: 'https://example.com/g2' }
  ];
  const sportsBios = { 'Grand Rapids Griffins': { text: longBio, source: 'https://griffinshockey.com/' } };
  // bio, no summary: teaser drawn, clipped to a short single line of text
  const a = loadPage({ page: 'sports', games, sportsBios });
  const htmlA = a.data.renderPanel('this', a.data.rows, {}).html;
  const teasers = [...htmlA.matchAll(/<p class="row-summary row-teaser">([^<]*)<\/p>/g)];
  assert.equal(teasers.length, 1, 'only the listing with a bio gets a teaser');
  assert.match(teasers[0][1], /^The Griffins are the AHL team of Grand Rapids\./);
  assert.ok(teasers[0][1].length <= 181, 'teaser is cut to about 180 characters');
  assert.match(teasers[0][1], /\u2026$/, 'a cut teaser ends with an ellipsis');
  // bio and a summary line: the summary stays, no teaser is added
  const b = loadPage({ page: 'sports', games, sportsBios, summaries: { teams: { 'Grand Rapids Griffins': 'AHL hockey.' } } });
  const htmlB = b.data.renderPanel('this', b.data.rows, {}).html;
  assert.equal(count(htmlB, /row-teaser/g), 0);
  assert.equal(count(htmlB, /class="row-summary"/g), 1);
  // no bio and no summary: no line at all
  const c = loadPage({ page: 'sports', games: [games[1]], sportsBios: {} });
  assert.doesNotMatch(c.data.renderPanel('this', c.data.rows, {}).html, /row-summary/);
});
