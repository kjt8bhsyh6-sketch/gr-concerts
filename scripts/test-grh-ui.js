// grh-ui.js: the filter, search, count and date-window logic (exported as window.GRH_LOGIC; no browser needed).
// Run: node scripts/test-grh-ui.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, concert } = require('./grh-page-env.js');

const SHOWS = [
  concert({ artist: 'Alpha Band', venue: 'The Intersection', genre: 'Rock', date: '2026-12-08', week: 'this' }),
  concert({ artist: 'Beta Quartet', venue: 'St. Cecilia Music Center', genre: 'Classical', date: '2026-12-10', week: 'this' }),
  concert({ artist: 'Gamma Strings', venue: 'DeVos Performance Hall', genre: 'Orchestral', date: '2026-12-16', week: 'next' }),
  concert({ artist: 'Delta Fest', venue: 'The Intersection', genre: 'Rock', date: '2026-12-30', end: '2027-01-02', week: 'later' }),
  concert({ artist: 'Café Épsilon', venue: 'Van Andel Arena', genre: 'Pop', date: '2027-01-20', week: 'later' })
];
const env = () => loadPage({ page: 'concerts', concerts: SHOWS, withUi: true });
// results come from another vm realm; copy to plain arrays before deepEqual
const titles = (rows) => Array.from(rows, (r) => r.title);
const none = { key: '', val: '', genre: '', onlyNew: false, mine: '' };

test('logic is exported even though no .view exists (no DOM needed)', () => {
  const { logic } = env();
  for (const k of ['norm', 'queryTokens', 'rowMatchesBase', 'rowInRange', 'tally', 'panelList', 'cssEsc']) assert.equal(typeof logic[k], 'function', k);
});

test('search ignores case and accents and needs every word', () => {
  const { data, logic } = env();
  const hit = (q) => titles(data.rows.filter((r) => logic.rowMatchesBase(r, none, logic.queryTokens(q))));
  assert.deepEqual(hit('cafe epsilon'), ['Café Épsilon']);
  assert.deepEqual(hit('ALPHA'), ['Alpha Band']);
  assert.deepEqual(hit('intersection rock').sort(), ['Alpha Band', 'Delta Fest']);
  assert.deepEqual(hit('alpha zzz'), []);
  assert.equal(hit('').length, 5);
});

test('venue filter matches exactly, and Classical also finds Orchestral', () => {
  const { data, logic } = env();
  const hit = (f) => titles(data.rows.filter((r) => logic.rowMatchesBase(r, { ...none, ...f }, [])));
  assert.deepEqual(hit({ key: 'venue', val: 'The Intersection' }).sort(), ['Alpha Band', 'Delta Fest']);
  assert.deepEqual(hit({ key: 'venue', val: 'The Intersect' }), []);
  assert.deepEqual(hit({ genre: 'Rock' }).sort(), ['Alpha Band', 'Delta Fest']);
  assert.deepEqual(hit({ genre: 'Classical' }).sort(), ['Beta Quartet', 'Gamma Strings']);
  assert.deepEqual(hit({ genre: 'Orchestral' }).sort(), ['Beta Quartet', 'Gamma Strings']);
});

test('"mine" shows nothing when saved picks are unavailable', () => {
  const { data, logic } = env();
  assert.equal(data.rows.filter((r) => logic.rowMatchesBase(r, { ...none, mine: 'going' }, [])).length, 0);
});

test('date windows include multi-day events that overlap, and exclude notes and undated rows', () => {
  const { data, logic } = env();
  const fest = data.rows.find((r) => r.title === 'Delta Fest');
  assert.equal(logic.rowInRange(fest, null), true);
  assert.equal(logic.rowInRange(fest, { from: '2027-01-01', to: '2027-01-01' }), true); // runs through Jan 2
  assert.equal(logic.rowInRange(fest, { from: '2027-01-03', to: '2027-01-31' }), false);
  assert.equal(logic.rowInRange(fest, { from: '2026-12-30', to: '2026-12-30' }), true);
  assert.equal(logic.rowInRange({ kind: 'note', date: '' }, { from: '2026-01-01', to: '2099-01-01' }), false);
  assert.equal(logic.rowInRange({ kind: 'sport', date: '' }, { from: '2026-01-01', to: '2099-01-01' }), false);
});

test('counts equal the rows that match, per window, under filters and ranges', () => {
  const { data, logic } = env();
  let t = logic.tally(data.rows, none, [], null);
  assert.deepEqual({ ...t.counts }, { this: 2, next: 1, later: 2 });
  assert.equal(t.rangeTotal, 5);
  t = logic.tally(data.rows, { ...none, key: 'venue', val: 'The Intersection' }, [], null);
  assert.deepEqual({ ...t.counts }, { this: 1, next: 0, later: 1 });
  t = logic.tally(data.rows, none, logic.queryTokens('strings'), null);
  assert.deepEqual({ ...t.counts }, { this: 0, next: 1, later: 0 });
  t = logic.tally(data.rows, none, [], { from: '2026-12-09', to: '2026-12-31' });
  assert.equal(t.rangeTotal, 3);
  // the list drawn for a window has exactly as many rows as that window's count
  for (const w of ['this', 'next', 'later']) {
    const f = { ...none, genre: 'Rock' };
    const n = logic.tally(data.rows, f, [], null).counts[w];
    assert.equal(logic.panelList(data.rows, w, f, [], null).length, n, w);
  }
});

test('panelList keeps a window to its own listings and applies the date range', () => {
  const { data, logic } = env();
  assert.deepEqual(titles(logic.panelList(data.rows, 'this', none, [], null)), ['Alpha Band', 'Beta Quartet']);
  const ranged = logic.panelList(data.rows, 'later', none, [], { from: '2027-01-15', to: '2027-02-01' });
  assert.deepEqual(titles(ranged), ['Café Épsilon']);
});

test('seasonal events count in every window they run in; the All list takes the range', () => {
  const r = loadPage({ page: 'seasonal', withUi: true, seasonal: [
    { type: 'Holiday', name: 'Lights', location: 'Park', when: 'Dec 1-Jan 5', sort: '2026-12-01', end: '2027-01-05', link: 'https://example.com/l' },
    { type: 'Market', name: 'Spring Fair', location: 'Hall', when: 'Apr 10', sort: '2027-04-10', link: 'https://example.com/s' }
  ] });
  const t = r.logic.tally(r.data.rows, { key: 'type', val: 'Holiday', genre: '', onlyNew: false, mine: '' }, [], null);
  assert.ok(t.counts.this >= 1);
  assert.equal(t.counts.later + t.counts.this + t.counts.next >= 1, true);
  const all = r.logic.panelList(r.data.rows, 'all', { key: '', val: '', genre: '', onlyNew: false, mine: '' }, [], { from: '2027-04-01', to: '2027-04-30' });
  assert.deepEqual(titles(all), ['Spring Fair']);
});

test('cssEsc makes a hash safe to use inside a selector', () => {
  const { logic } = env();
  const e = logic.cssEsc('show-x"] , body{}');
  assert.doesNotMatch(e, /"\]/);
  assert.match(e, /\\"/);
  assert.equal(logic.cssEsc('show-abc_1'), 'show-abc_1');
});

test('scroll cue and chooser helpers are exported on GRH_LOGIC without a DOM', () => {
  const { logic } = env();
  for (const k of ['scrollEdges', 'scrollStep', 'chooserKeyAction']) {
    assert.equal(typeof logic[k], 'function', k);
  }
});

test('scrollEdges and scrollStep handle overflow, boundaries, 2px tolerance, and rounding', () => {
  const { logic } = env();
  const edges = (x, cw, sw) => ({ ...logic.scrollEdges(x, cw, sw) });

  // no overflow (including within 2px tolerance and zero dimensions)
  assert.deepEqual(edges(0, 400, 300), { overflow: false, atStart: true, atEnd: true });
  assert.deepEqual(edges(0, 400, 400), { overflow: false, atStart: true, atEnd: true });
  assert.deepEqual(edges(0, 400, 402), { overflow: false, atStart: true, atEnd: true });
  assert.deepEqual(edges(0, 0, 0), { overflow: false, atStart: true, atEnd: true });

  // overflow at start (2px tolerance + negative overscroll)
  assert.deepEqual(edges(0, 400, 800), { overflow: true, atStart: true, atEnd: false });
  assert.deepEqual(edges(2, 400, 800), { overflow: true, atStart: true, atEnd: false });
  assert.deepEqual(edges(-5, 400, 800), { overflow: true, atStart: true, atEnd: false });

  // overflow in middle
  assert.deepEqual(edges(3, 400, 800), { overflow: true, atStart: false, atEnd: false });
  assert.deepEqual(edges(200, 400, 800), { overflow: true, atStart: false, atEnd: false });
  assert.deepEqual(edges(397, 400, 800), { overflow: true, atStart: false, atEnd: false });

  // overflow at end (2px tolerance + overscroll past max)
  assert.deepEqual(edges(398, 400, 800), { overflow: true, atStart: false, atEnd: true });
  assert.deepEqual(edges(400, 400, 800), { overflow: true, atStart: false, atEnd: true });
  assert.deepEqual(edges(420, 400, 800), { overflow: true, atStart: false, atEnd: true });

  // scrollStep: 70% rounded, signed, no -0
  assert.equal(logic.scrollStep(500, 1), 350);
  assert.equal(logic.scrollStep(500, -1), -350);
  assert.equal(logic.scrollStep(333, 1), 233);
  assert.equal(logic.scrollStep(333, -1), -233);
  assert.equal(logic.scrollStep(0, 1), 0);
  assert.equal(logic.scrollStep(0, -1), 0);
  assert.equal(logic.scrollStep(500, 0), 0);
});

test('chooserKeyAction covers open, close, next, prev, and ignored keys', () => {
  const { logic } = env();
  const cases = [
    ['ArrowDown', false, true, 'open-first'],
    ['ArrowDown', true, true, 'open-first'],
    ['ArrowDown', true, false, 'next'],
    ['ArrowDown', false, false, null],
    ['ArrowUp', true, false, 'prev'],
    ['ArrowUp', false, false, null],
    ['ArrowUp', true, true, null],
    ['ArrowUp', false, true, null],
    ['Escape', true, true, 'close-focus-trigger'],
    ['Escape', true, false, 'close-focus-trigger'],
    ['Escape', false, true, null],
    ['Escape', false, false, null],
    ['Enter', false, true, null],
    ['Tab', true, false, null],
    [' ', false, true, null],
    ['ArrowLeft', true, false, null],
    ['ArrowRight', true, false, null]
  ];
  for (const [key, isOpen, onTrigger, want] of cases) {
    assert.equal(logic.chooserKeyAction(key, isOpen, onTrigger), want, `${key} open=${isOpen} trig=${onTrigger}`);
  }
});
