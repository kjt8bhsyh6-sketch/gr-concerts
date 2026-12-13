// Validates places-gr.json (the cached OpenStreetMap places feed for the Android app) and the
// refresh script's pure helpers. Place data (c) OpenStreetMap contributors (ODbL).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const FEED = path.join(__dirname, '..', 'places-gr.json');
const OVERLAY = path.join(__dirname, '..', 'data', 'places-gr-curated-overlay.json');
const CURATED = ['summary', 'knownFor', 'curatedSource', 'curatedAt'];
const OVERLAY_SHA1 = '3f75838e608344125421d21971eea37ec3479f7f';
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
    // Base OSM fields first, in a fixed order; curated places append the four curated fields after them.
    assert.deepEqual(Object.keys(p).slice(0, keys.length), keys, p.id);
    assert.ok([0, CURATED.length].includes(Object.keys(p).length - keys.length), p.id + ' has all or none of the curated fields');
    if (Object.keys(p).length > keys.length) assert.deepEqual(Object.keys(p).slice(keys.length), CURATED, p.id);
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

// ---- Curated overlay (Pepper's verified summaries / knownFor), merged by exact id ----
const crypto = require('crypto');
const overlayRaw = fs.readFileSync(OVERLAY);
const overlay = JSON.parse(overlayRaw.toString('utf8'));
const byId = new Map(feed.places.map((p) => [p.id, p]));

test('overlay file is intact and well-formed (54 entries: 40 DINNER, 14 DRINKS)', () => {
  assert.equal(crypto.createHash('sha1').update(overlayRaw).digest('hex'), OVERLAY_SHA1, 'overlay is committed verbatim');
  assert.equal(overlay.schemaVersion, 1);
  assert.deepEqual(Object.keys(overlay), ['schemaVersion', 'generatedAt', 'sourceFeed', 'entries']);
  assert.equal(overlay.entries.length, 54);
  assert.equal(new Set(overlay.entries.map((e) => e.id)).size, 54, 'no duplicate overlay ids');
  for (const e of overlay.entries) {
    assert.deepEqual(Object.keys(e), ['id', 'name', 'summary', 'knownFor', 'curatedSource', 'curatedAt'], e.id);
    assert.match(e.id, /^(node|way|relation)\/\d+$/);
    assert.ok(e.summary.trim().length > 0 && Array.isArray(e.knownFor) && e.knownFor.length > 0, e.id);
    for (const k of e.knownFor) assert.ok(typeof k.item === 'string' && k.item.trim() && typeof k.note === 'string', e.id + ' knownFor shape');
    assert.match(e.curatedSource, /^https?:\/\//, e.id + ' curatedSource');
    assert.match(e.curatedAt, /^\d{4}-\d{2}-\d{2}$/, e.id + ' curatedAt');
  }
  const kinds = overlay.entries.map((e) => (byId.get(e.id) || {}).kind);
  assert.equal(kinds.filter((k) => k === 'DINNER').length, 40);
  assert.equal(kinds.filter((k) => k === 'DRINKS').length, 14);
});

test('places-gr.json stays schemaVersion 1 with 926 places and ODbL attribution after the merge', () => {
  assert.equal(feed.schemaVersion, 1);
  assert.equal(feed.places.length, 926);
  assert.deepEqual(feed.counts, { total: 926, dinner: 718, drinks: 92, parking: 116 });
  assert.match(feed.attribution, /OpenStreetMap contributors \(ODbL\)/);
  assert.equal(feed.attributionUrl, 'https://www.openstreetmap.org/copyright');
});

test('exactly 54 places carry curated fields, matching the overlay by exact id (0 unmatched)', () => {
  const curated = feed.places.filter((p) => 'summary' in p || 'knownFor' in p || 'curatedSource' in p || 'curatedAt' in p);
  assert.equal(curated.length, 54);
  const unmatched = overlay.entries.filter((e) => !byId.has(e.id));
  assert.equal(unmatched.length, 0);
  for (const e of overlay.entries) {
    const p = byId.get(e.id);
    assert.equal(p.name, e.name, e.id + ' name agrees with OSM');
    for (const k of CURATED) assert.deepEqual(p[k], e[k], e.id + ' ' + k);
    assert.ok(p.kind === 'DINNER' || p.kind === 'DRINKS', e.id + ' curated places are dinner or drinks');
  }
  assert.equal(curated.filter((p) => p.kind === 'DINNER').length, 40);
  assert.equal(curated.filter((p) => p.kind === 'DRINKS').length, 14);
});

test('regenerating from the un-curated feed reproduces places-gr.json byte for byte (merge is deterministic and idempotent)', async () => {
  const { mergeCurated, serialize, parseOverlay } = await import('./refresh-places-gr.mjs');
  const stripped = { ...feed, places: feed.places.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !CURATED.includes(k)))) };
  assert.ok(stripped.places.every((p) => Object.keys(p).length === 11), 'base places have exactly the 11 original fields');
  const entries = parseOverlay(overlay);
  const once = mergeCurated(stripped, entries);
  assert.equal(once.matched, 54);
  assert.deepEqual(once.missing, []);
  assert.deepEqual(once.byKind, { DINNER: 40, DRINKS: 14 });
  assert.equal(serialize(once.feed), fs.readFileSync(FEED, 'utf8'));
  assert.equal(serialize(mergeCurated(once.feed, entries).feed), serialize(once.feed), 'second merge changes nothing');
});

test('merge preserves curated fields across an Overpass refresh and leaves other places untouched', async () => {
  const { buildFeed, mergeCurated, parseOverlay } = await import('./refresh-places-gr.mjs');
  const els = [
    { type: 'node', id: 1, lat: 42.96, lon: -85.67, tags: { amenity: 'restaurant', name: 'Curated Cafe', cuisine: 'thai', opening_hours: 'Mo-Su 11:00-21:00' } },
    { type: 'node', id: 2, lat: 42.97, lon: -85.66, tags: { amenity: 'bar', name: 'Plain Bar' } },
    { type: 'way', id: 3, center: { lat: 42.95, lon: -85.68 }, tags: { amenity: 'parking', parking: 'multi-storey', operator: 'DASH' } },
  ];
  const entry = { id: 'node/1', name: 'Curated Cafe', summary: 'S', knownFor: [{ item: 'Pad Thai', note: 'N' }], curatedSource: 'https://example.test/menu', curatedAt: '2026-12-12' };
  const overlayEntries = parseOverlay({ schemaVersion: 1, entries: [entry, { ...entry, id: 'node/999', name: 'Gone Place' }] });
  const snapshot = JSON.stringify(overlayEntries);
  const warnings = [];

  const refresh = buildFeed(els, 'https://example.test/api/interpreter', new Date('2026-12-19T12:00:00Z'));
  const plainBefore = JSON.stringify(refresh.places.filter((p) => p.id !== 'node/1'));
  const merged = mergeCurated(refresh, overlayEntries, (m) => warnings.push(m));
  const curated = merged.feed.places.find((p) => p.id === 'node/1');
  assert.deepEqual(CURATED.map((k) => curated[k]), [entry.summary, entry.knownFor, entry.curatedSource, entry.curatedAt]);
  assert.equal(curated.cuisine, 'thai', 'OSM fields still refresh');
  assert.equal(curated.openingHours, 'Mo-Su 11:00-21:00');
  assert.equal(JSON.stringify(merged.feed.places.filter((p) => p.id !== 'node/1')), plainBefore, 'non-curated places untouched');
  assert.equal(merged.matched, 1);
  assert.deepEqual(merged.missing, ['node/999']);
  assert.ok(warnings.some((w) => w.includes('node/999')), 'warns about the missing overlay id');
  assert.deepEqual({ ...merged.feed, places: 0 }, { ...refresh, places: 0 }, 'envelope unchanged');
  assert.equal(JSON.stringify(overlayEntries), snapshot, 'overlay entries are not mutated');
  assert.notEqual(curated.knownFor, entry.knownFor, 'curated arrays are copied, not shared');

  // Curated values win over anything already on the place; stale curated data is dropped when an entry is removed.
  const tampered = { ...refresh, places: refresh.places.map((p) => (p.id === 'node/1' ? { ...p, summary: 'OLD', curatedAt: '1999-01-01' } : { ...p, summary: 'STALE' })) };
  const fixed = mergeCurated(tampered, overlayEntries).feed.places;
  assert.equal(fixed.find((p) => p.id === 'node/1').summary, 'S');
  assert.equal(fixed.find((p) => p.id === 'node/1').curatedAt, '2026-12-12');
  assert.ok(fixed.filter((p) => p.id !== 'node/1').every((p) => !('summary' in p)));
});

test('parseOverlay rejects malformed overlays', async () => {
  const { parseOverlay } = await import('./refresh-places-gr.mjs');
  const ok = { id: 'node/1', name: 'A', summary: 'S', knownFor: [{ item: 'i', note: 'n' }], curatedSource: 'https://x.test', curatedAt: '2026-12-12' };
  assert.equal(parseOverlay({ schemaVersion: 1, entries: [ok] }).length, 1);
  assert.throws(() => parseOverlay({ schemaVersion: 2, entries: [ok] }), /schemaVersion/);
  assert.throws(() => parseOverlay({ schemaVersion: 1, entries: [ok, ok] }), /duplicate/);
  assert.throws(() => parseOverlay({ schemaVersion: 1, entries: [{ ...ok, id: 'x' }] }), /bad id/);
  assert.throws(() => parseOverlay({ schemaVersion: 1, entries: [{ ...ok, summary: '' }] }), /summary/);
  assert.throws(() => parseOverlay({ schemaVersion: 1, entries: [{ ...ok, knownFor: [] }] }), /knownFor/);
});

test('--merge-only is deterministic, offline, and leaves the overlay file untouched', async () => {
  const { execFileSync } = require('child_process');
  const os = require('os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'places-merge-'));
  const out = path.join(tmp, 'places-gr.json');
  const stripped = { ...feed, places: feed.places.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !CURATED.includes(k)))) };
  const { serialize } = await import('./refresh-places-gr.mjs');
  fs.writeFileSync(out, serialize(stripped));
  const before = crypto.createHash('sha1').update(fs.readFileSync(OVERLAY)).digest('hex');
  const run = () => execFileSync(process.execPath, [path.join(__dirname, 'refresh-places-gr.mjs'), '--merge-only', '--out', out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  run();
  assert.equal(fs.readFileSync(out, 'utf8'), fs.readFileSync(FEED, 'utf8'));
  run();
  assert.equal(fs.readFileSync(out, 'utf8'), fs.readFileSync(FEED, 'utf8'), 'second run identical');
  assert.equal(crypto.createHash('sha1').update(fs.readFileSync(OVERLAY)).digest('hex'), before, 'overlay unchanged');
  fs.rmSync(tmp, { recursive: true });
});
