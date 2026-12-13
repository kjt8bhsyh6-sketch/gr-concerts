// Split-pane v1 logic: quick facts (no duplicate venue chip), row micro-facts, page script order, and no Plan It
// (nearby parking / dinner / drinks) code on the website (Bill, 2026-12-12: those are for the apps only).
// Run: node --test scripts/test-grh-split.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const S = require('../grh-split.js');

test('quick facts never repeat the venue and never invent Free/Indoors', () => {
  const item = { kind: 'concert', title: 'Annie', venue: 'Grand Rapids Civic Theatre', date: '2026-11-20', end: '2026-12-20', facts: [['Dates & Time', 'x'], ['Venue', 'Grand Rapids Civic Theatre'], ['Presented by', 'Grand Rapids Civic Theatre']] };
  const qf = S.quickFacts(item);
  assert.deepEqual(qf, [['Run', 'Through Dec 20']]);
  assert.ok(!qf.some((f) => /indoor/i.test(f.join(' '))));
  assert.equal(S.isFree({ title: 'Annie' }), false);
  assert.equal(S.isFree({ title: 'FREE - Improv Jam' }), true);
  assert.equal(S.isFree({ title: 'Free Show Friday: The Mannequins' }), true);
  assert.equal(S.isFree({ title: 'Freedom Rock' }), false);
});

test('row micro-facts: Free from the title, run only for multi-day seasonal events', () => {
  assert.deepEqual(S.rowFacts({ kind: 'concert', title: 'Free Show Friday' }), [{ cls: 'free', text: 'Free' }]);
  assert.deepEqual(S.rowFacts({ kind: 'seasonal', isConcert: false, title: 'Lights', date: '2026-11-20', endDate: '2026-12-31' }), [{ cls: 'run', text: 'Through Dec 31' }]);
  assert.deepEqual(S.rowFacts({ kind: 'concert', title: 'Annie' }), []);
});

test('pages load grh-split.js after grh-ui.js with the same cache-bust stamp', () => {
  for (const f of ['index.html', 'sports.html', 'seasonal.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const m = /grh-ui\.js\?v=(\d+)"><\/script><script src="grh-split\.js\?v=(\d+)">/.exec(html);
    assert.ok(m, f);
    assert.ok(m[1] === m[2], f);
    assert.ok(!html.includes('venue-geo'), f + ' no venue-geo.js');
    assert.ok(html.includes('grh.css?v=' + m[1]), f + ' css stamp');
  }
});

test('website code has no Plan It / nearby parking / dinner / drinks feature and never fetches places-gr.json', () => {
  const root = path.join(__dirname, '..');
  for (const f of ['grh-split.js', 'grh-ui.js', 'grh-render.js', 'index.html', 'sports.html', 'seasonal.html']) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/places-gr\.json/.test(t), f + ' must not reference places-gr.json');
    assert.ok(!/venue-geo|VENUE_GEO|sp-near|sp-place|sp-osm|fillNearby/.test(t), f + ' must not contain nearby-places code');
    assert.ok(!/&amp; parking|& parking/i.test(t), f + ' no "& parking" heading');
  }
  const css = fs.readFileSync(path.join(root, 'grh.css'), 'utf8');
  assert.ok(!/\.sp-(near|place|osm)\b/.test(css), 'grh.css nearby styles removed');
  assert.ok(!fs.existsSync(path.join(root, 'venue-geo.js')), 'venue-geo.js deleted');
});
