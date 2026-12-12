// Validates places-gr.json (the cached OpenStreetMap places feed for the Android app) and the
// refresh script's pure helpers. Place data (c) OpenStreetMap contributors (ODbL).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const FEED = path.join(__dirname, '..', 'places-gr.json');
const KINDS = ['DINNER', 'DRINKS', 'PARKING'];
const AMENITIES = {
  DINNER: ['restaurant', 'cafe', 'fast_food', 'food_court'],
  DRINKS: ['bar', 'pub', 'biergarten', 'nightclub', 'brewery', 'winery', 'distillery', 'cidery'],
  PARKING: ['parking'],
};
const feed = JSON.parse(fs.readFileSync(FEED, 'utf8'));
const decimals = (n) => { const s = String(n); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };

test('envelope', () => {
  assert.equal(feed.schemaVersion, 1);
  assert.match(feed.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.ok(!Number.isNaN(Date.parse(feed.generatedAt)));
  assert.ok(Date.parse(feed.generatedAt) <= Date.now() + 60000, 'generatedAt is not in the future');
  assert.equal(feed.attribution, 'Place data \u00a9 OpenStreetMap contributors (ODbL)');
  assert.equal(feed.attributionUrl, 'https://www.openstreetmap.org/copyright');
  assert.match(feed.source, /^https:\/\/.+\/api\/interpreter$/);
  assert.deepEqual(feed.bbox, [42.85, -85.82, 43.08, -85.48]);
  assert.deepEqual(Object.keys(feed), ['schemaVersion', 'generatedAt', 'attribution', 'attributionUrl', 'source', 'bbox', 'counts', 'places']);
});

test('counts match places and every category is non-empty', () => {
  const c = feed.counts;
  assert.equal(c.total, feed.places.length);
  for (const k of KINDS) {
    const n = feed.places.filter((p) => p.kind === k).length;
    assert.equal(c[k.toLowerCase()], n, k + ' count');
    assert.ok(n > 0, k + ' is non-empty');
  }
  assert.equal(c.dinner + c.drinks + c.parking, c.total);
});

test('every place has the required fields and sane values', () => {
  const [s, w, n, e] = feed.bbox;
  const keys = ['id', 'name', 'lat', 'lon', 'kind', 'amenity', 'openingHours', 'phone', 'website', 'cuisine', 'address'];
  for (const p of feed.places) {
    assert.deepEqual(Object.keys(p), keys, p.id);
    assert.match(p.id, /^(node|way|relation)\/\d+$/);
    assert.equal(typeof p.name, 'string');
    assert.ok(p.name.trim().length > 0, p.id + ' name');
    assert.ok(KINDS.includes(p.kind), p.id + ' kind');
    assert.ok(AMENITIES[p.kind].includes(p.amenity), p.id + ' amenity ' + p.amenity + ' for ' + p.kind);
    assert.ok(Number.isFinite(p.lat) && Number.isFinite(p.lon), p.id + ' coords');
    assert.ok(p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e, p.id + ' inside bbox');
    assert.ok(decimals(p.lat) <= 6 && decimals(p.lon) <= 6, p.id + ' max 6 decimals');
    for (const k of ['openingHours', 'phone', 'website', 'cuisine', 'address']) {
      assert.ok(p[k] === null || (typeof p[k] === 'string' && p[k].trim() === p[k] && p[k].length > 0), p.id + ' ' + k);
    }
    if (p.website !== null) assert.match(p.website, /^https?:\/\//i, p.id + ' website');
    if (p.kind !== 'DINNER') assert.equal(p.cuisine, null, p.id + ' cuisine only on dinner');
  }
});

test('no duplicate ids and a deterministic order (kind, name, id)', () => {
  const ids = feed.places.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  for (let i = 1; i < feed.places.length; i++) {
    const a = feed.places[i - 1], b = feed.places[i];
    const order = cmp(a.kind, b.kind) || cmp(a.name.toLowerCase(), b.name.toLowerCase()) || cmp(a.id, b.id);
    assert.ok(order <= 0, 'out of order at ' + b.id);
  }
});

test('size stays small enough for a phone (under 600 KB raw)', () => {
  assert.ok(fs.statSync(FEED).size < 600 * 1024);
});

test('refresh helpers: toPlace / buildAddress / buildFeed', async () => {
  const { toPlace, buildAddress, buildFeed, buildQuery, BBOX } = await import('./refresh-places-gr.mjs');
  assert.match(buildQuery(), /\[out:json\].*out center tags;$/);
  assert.deepEqual(BBOX, feed.bbox);

  assert.equal(buildAddress({ 'addr:housenumber': '235', 'addr:street': 'Cesar E. Chavez Ave SW', 'addr:city': 'Grand Rapids', 'addr:state': 'MI' }),
    '235 Cesar E. Chavez Ave SW, Grand Rapids, MI');
  assert.equal(buildAddress({ 'addr:city': 'Grand Rapids' }), null);

  const pub = toPlace({ type: 'node', id: 1, lat: 42.9585123456, lon: -85.6742, tags: { amenity: 'pub', name: 'X Pub', opening_hours: 'Mo-Su 11:00-23:00', 'contact:phone': '+1-616-555-0100' } });
  assert.deepEqual([pub.id, pub.kind, pub.amenity, pub.lat, pub.phone, pub.openingHours], ['node/1', 'DRINKS', 'pub', 42.958512, '+1-616-555-0100', 'Mo-Su 11:00-23:00']);
  const brewery = toPlace({ type: 'way', id: 2, center: { lat: 42.96, lon: -85.67 }, tags: { craft: 'brewery', name: 'B' } });
  assert.deepEqual([brewery.kind, brewery.amenity], ['DRINKS', 'brewery']);
  assert.equal(toPlace({ type: 'node', id: 3, lat: 42.9, lon: -85.6, tags: { amenity: 'restaurant' } }), null, 'unnamed restaurant skipped');
  assert.equal(toPlace({ type: 'node', id: 4, lat: 42.9, lon: -85.6, tags: { amenity: 'school', name: 'S' } }), null);

  const ramp = { type: 'way', id: 5, center: { lat: 42.96, lon: -85.67 }, tags: { amenity: 'parking', parking: 'multi-storey', operator: 'DASH' } };
  assert.equal(toPlace(ramp).name, 'DASH Parking ramp');
  for (const access of ['private', 'no', 'customers', 'employees']) {
    assert.equal(toPlace({ ...ramp, tags: { ...ramp.tags, access } }), null, 'access=' + access + ' skipped');
  }
  assert.ok(toPlace({ ...ramp, tags: { ...ramp.tags, access: 'yes' } }));

  const built = buildFeed([
    { type: 'node', id: 9, lat: 42.9, lon: -85.6, tags: { amenity: 'bar', name: 'Dup' } },
    { type: 'node', id: 9, lat: 42.9, lon: -85.6, tags: { amenity: 'bar', name: 'Dup' } },
  ], 'https://example.test/api/interpreter', new Date('2026-12-12T20:30:00.123Z'));
  assert.equal(built.generatedAt, '2026-12-12T20:30:00Z');
  assert.deepEqual(built.counts, { total: 1, dinner: 0, drinks: 1, parking: 0 });
});
