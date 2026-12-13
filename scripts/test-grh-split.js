// Split-pane v1 logic: venue matching, nearby places from places-gr.json, quick facts (no duplicate venue chip).
// Run: node --test scripts/test-grh-split.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const S = require('../grh-split.js');
const GEO = require('../venue-geo.js');
const PLACES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'places-gr.json'), 'utf8')).places;

test('venue matching: exact, parenthetical and "at" forms; unknown venues return null (no guessing)', () => {
  assert.equal(S.matchVenue(GEO, 'Van Andel Arena').k, 'van andel arena');
  assert.ok(S.matchVenue(GEO, 'The Stache (at The Intersection)', 'The Intersection, 133 Cesar E. Chavez Ave SW'));
  assert.equal(S.matchVenue(GEO, 'Totally Made Up Hall'), null);
  assert.equal(S.matchVenue(GEO, ''), null);
});

test('haversine distance is sane (Van Andel Arena to DeVos Hall ~ 0.3-0.8 km)', () => {
  const d = S.haversine(42.9622423, -85.6715921, 42.9670, -85.6720);
  assert.ok(d > 300 && d < 800, String(d));
});

test('nearby: 1 parking ramp + up to 3 dinner/drinks, nearest first, within range, no fast food', () => {
  const g = S.matchVenue(GEO, 'Van Andel Arena');
  const n = S.nearby(PLACES, g);
  assert.equal(n.parking.length, 1);
  assert.equal(n.parking[0].p.kind, 'PARKING');
  assert.ok(n.food.length >= 2 && n.food.length <= 3);
  n.food.forEach((x) => { assert.ok(x.p.kind === 'DINNER' || x.p.kind === 'DRINKS'); assert.notEqual(x.p.amenity, 'fast_food'); assert.ok(x.d <= 1200); });
  for (let i = 1; i < n.food.length; i++) assert.ok(n.food[i].d >= n.food[i - 1].d);
  assert.deepEqual(S.nearby(PLACES, null), { parking: [], food: [] });
  assert.deepEqual(S.nearby(PLACES, { lat: 40, lon: -80 }), { parking: [], food: [] }, 'far-away point gets nothing');
});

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

test('pages load venue-geo.js and grh-split.js after grh-ui.js with the same cache-bust stamp', () => {
  for (const f of ['index.html', 'sports.html', 'seasonal.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const m = /grh-ui\.js\?v=(\d+)"><\/script><script src="venue-geo\.js\?v=(\d+)"><\/script><script src="grh-split\.js\?v=(\d+)">/.exec(html);
    assert.ok(m, f);
    assert.ok(m[1] === m[2] && m[2] === m[3], f);
    assert.ok(html.includes('grh.css?v=' + m[1]), f + ' css stamp');
  }
});
