// Validates places-gr.json (the cached OpenStreetMap places feed for the GR Happenings apps: Grand Rapids metro + 10 out-of-town city rings) and the
// refresh script's pure helpers. Place data (c) OpenStreetMap contributors (ODbL).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const FEED = path.join(__dirname, '..', 'places-gr.json');
const OVERLAY = path.join(__dirname, '..', 'data', 'places-gr-curated-overlay.json');
const CURATED = ['summary', 'knownFor', 'curatedSource', 'curatedAt'];
const OOT_OVERLAY = path.join(__dirname, '..', 'data', 'out-of-town-curated-places.json');
const OVERLAY_SHA1 = '3f75838e608344125421d21971eea37ec3479f7f';
const OOT_OVERLAY_SHA1 = '1d43ddc99bd7bb0610a3204fbd6dbfbe4fcaf73e';
const isCuratedPlace = (p) => p.id.startsWith('curated/');
const KINDS = ['DINNER', 'DRINKS', 'PARKING'];
const AMENITIES = {
  DINNER: ['restaurant', 'cafe', 'fast_food', 'food_court'],
  DRINKS: ['bar', 'pub', 'biergarten', 'nightclub', 'brewery', 'winery', 'distillery', 'cidery'],
  PARKING: ['parking'],
};
const feed = JSON.parse(fs.readFileSync(FEED, 'utf8'));
const GR_BBOX = [42.85, -85.82, 43.08, -85.48];
// Whole West/Central MI coverage: envelope of the GR box, every ring and every place, rounded outward to 3 decimals.
const FULL_BBOX = [41.754, -86.781, 43.64, -84.669];
const inGrBox = (p) => p.lat >= GR_BBOX[0] && p.lat <= GR_BBOX[2] && p.lon >= GR_BBOX[1] && p.lon <= GR_BBOX[3];
const CITY_IDS = ['wayland-gun-lake', 'holland', 'mt-pleasant-soaring-eagle', 'new-buffalo-four-winds', 'lowell', 'saugatuck', 'battle-creek-firekeepers', 'allendale-gvsu', 'fennville-crane-orchards', 'zeeland'];
const { distanceM } = (() => {
  const toRad = (d) => (d * Math.PI) / 180;
  return { distanceM: (a1, o1, a2, o2) => { const x = Math.sin(toRad(a2 - a1) / 2) ** 2 + Math.cos(toRad(a1)) * Math.cos(toRad(a2)) * Math.sin(toRad(o2 - o1) / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(x)); } };
})();
const decimals = (n) => { const s = String(n); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };

test('envelope', () => {
  assert.equal(feed.schemaVersion, 1);
  assert.match(feed.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.ok(!Number.isNaN(Date.parse(feed.generatedAt)));
  assert.ok(Date.parse(feed.generatedAt) <= Date.now() + 60000, 'generatedAt is not in the future');
  assert.equal(feed.attribution, 'Place data \u00a9 OpenStreetMap contributors (ODbL)');
  assert.equal(feed.attributionUrl, 'https://www.openstreetmap.org/copyright');
  assert.match(feed.source, /^https:\/\/.+\/api\/interpreter$/);
  assert.deepEqual(feed.bbox, FULL_BBOX);
  assert.deepEqual(Object.keys(feed), ['schemaVersion', 'generatedAt', 'attribution', 'attributionUrl', 'source', 'bbox', 'coverage', 'counts', 'places']);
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
    assert.match(p.id, /^((node|way|relation)\/\d+|curated\/[a-z0-9-]+\/[a-z0-9-]+)$/);
    if (isCuratedPlace(p)) assert.equal(Object.keys(p).length, keys.length + CURATED.length, p.id + ' curated places carry all four curated fields');
    assert.equal(typeof p.name, 'string');
    assert.ok(p.name.trim().length > 0, p.id + ' name');
    assert.ok(KINDS.includes(p.kind), p.id + ' kind');
    assert.ok(AMENITIES[p.kind].includes(p.amenity), p.id + ' amenity ' + p.amenity + ' for ' + p.kind);
    assert.ok(Number.isFinite(p.lat) && Number.isFinite(p.lon), p.id + ' coords');
    assert.ok((p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e) || feed.coverage.some((c) => c.rings.some((r) => distanceM(p.lat, p.lon, r.lat, r.lon) <= r.radiusM)), p.id + ' inside the GR bbox or a coverage ring');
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
  assert.ok(feed.places.length < 2500);
  assert.ok(fs.statSync(FEED).size < 600 * 1024);
});

test('refresh helpers: toPlace / buildAddress / buildFeed', async () => {
  const { toPlace, buildAddress, buildFeed, buildQuery, BBOX } = await import('./refresh-places-gr.mjs');
  assert.match(buildQuery(), /\[out:json\].*out center tags;$/);
  assert.deepEqual(BBOX, GR_BBOX);
  assert.match(buildQuery(BBOX), /nwr\["amenity"="parking"\]\(42\.85,-85\.82,43\.08,-85\.48\)/);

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
const ootRaw = fs.readFileSync(OOT_OVERLAY);
const ootOverlay = JSON.parse(ootRaw.toString('utf8'));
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

test('places-gr.json stays schemaVersion 1; the Grand Rapids box keeps its 923 places (926 minus 3 duplicate twins) and ODbL attribution after the merge', () => {
  assert.equal(feed.schemaVersion, 1);
  const gr = feed.places.filter(inGrBox);
  assert.equal(gr.length, 923, 'Grand Rapids metro box: 926 before the duplicate cleanup (KCM, That Early Bird, Taco Bell)');
  assert.deepEqual({ dinner: gr.filter((p) => p.kind === 'DINNER').length, drinks: gr.filter((p) => p.kind === 'DRINKS').length, parking: gr.filter((p) => p.kind === 'PARKING').length }, { dinner: 715, drinks: 92, parking: 116 });
  assert.equal(feed.places.length, 1796);
  assert.deepEqual(feed.counts, { total: 1796, dinner: 1124, drinks: 141, parking: 531 });
  assert.match(feed.attribution, /OpenStreetMap contributors \(ODbL\)/);
  assert.equal(feed.attributionUrl, 'https://www.openstreetmap.org/copyright');
});

test('85 places carry curated fields (54 Grand Rapids + 31 out-of-town); the 54 match the Grand Rapids overlay by exact id (0 unmatched)', () => {
  const curated = feed.places.filter((p) => 'summary' in p || 'knownFor' in p || 'curatedSource' in p || 'curatedAt' in p);
  assert.equal(curated.length, 85);
  assert.equal(curated.filter((p) => p.knownFor && p.summary).length, 85);
  assert.equal(curated.filter(inGrBox).length, 54, 'all 54 Grand Rapids curated entries intact');
  const unmatched = overlay.entries.filter((e) => !byId.has(e.id));
  assert.equal(unmatched.length, 0);
  for (const e of overlay.entries) {
    const p = byId.get(e.id);
    assert.equal(p.name, e.name, e.id + ' name agrees with OSM');
    for (const k of CURATED) assert.deepEqual(p[k], e[k], e.id + ' ' + k);
    assert.ok(p.kind === 'DINNER' || p.kind === 'DRINKS', e.id + ' curated places are dinner or drinks');
  }
  const grCurated = curated.filter(inGrBox);
  assert.equal(grCurated.filter((p) => p.kind === 'DINNER').length, 40);
  assert.equal(grCurated.filter((p) => p.kind === 'DRINKS').length, 14);
});

test('regenerating from the un-curated feed reproduces places-gr.json byte for byte (merge is deterministic and idempotent)', async () => {
  const { mergeCurated, serialize, parseOverlay } = await import('./refresh-places-gr.mjs');
  const { mergeAllCurated, parseOutOfTownOverlay } = await import('./refresh-places-gr.mjs');
  const stripped = { ...feed, places: feed.places.filter((p) => !isCuratedPlace(p)).map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !CURATED.includes(k)))) };
  assert.ok(stripped.places.every((p) => Object.keys(p).length === 11), 'base places have exactly the 11 original fields');
  const entries = parseOverlay(overlay);
  const oot = parseOutOfTownOverlay(ootOverlay);
  const warnings = [];
  const once = mergeAllCurated(stripped, entries, oot, (m) => warnings.push(m));
  assert.equal(once.curatedTotal, 85);
  assert.equal(once.matched, 76);
  assert.equal(once.added, 9);
  assert.deepEqual(once.missing, []);
  assert.deepEqual(once.byKind, { DINNER: 53, DRINKS: 23 });
  assert.equal(serialize(once.feed), fs.readFileSync(FEED, 'utf8'));
  assert.equal(serialize(mergeAllCurated(once.feed, entries, oot).feed), serialize(once.feed), 'second merge changes nothing');
  assert.equal(serialize(mergeAllCurated(mergeAllCurated(once.feed, entries, oot).feed, entries, oot).feed), serialize(once.feed), 'third too');
  assert.ok(warnings.every((w) => /^name mismatch/.test(w)), 'only name-spelling warnings (merged by id)');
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
  const stripped = { ...feed, places: feed.places.filter((p) => !isCuratedPlace(p)).map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !CURATED.includes(k)))) };
  const { serialize } = await import('./refresh-places-gr.mjs');
  fs.writeFileSync(out, serialize(stripped));
  const before = crypto.createHash('sha1').update(fs.readFileSync(OVERLAY)).digest('hex');
  const ootBefore = crypto.createHash('sha1').update(fs.readFileSync(OOT_OVERLAY)).digest('hex');
  const run = () => execFileSync(process.execPath, [path.join(__dirname, 'refresh-places-gr.mjs'), '--merge-only', '--out', out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  run();
  assert.equal(fs.readFileSync(out, 'utf8'), fs.readFileSync(FEED, 'utf8'));
  run();
  assert.equal(fs.readFileSync(out, 'utf8'), fs.readFileSync(FEED, 'utf8'), 'second run identical');
  assert.equal(crypto.createHash('sha1').update(fs.readFileSync(OVERLAY)).digest('hex'), before, 'overlay unchanged');
  assert.equal(crypto.createHash('sha1').update(fs.readFileSync(OOT_OVERLAY)).digest('hex'), ootBefore, 'out-of-town overlay unchanged');
  fs.rmSync(tmp, { recursive: true });
});

// ---- Out-of-town coverage rings (10 venue cities) ----
const CITY_COUNTS = {
  'wayland-gun-lake': { total: 49, dinner: 15, drinks: 2, parking: 32 },
  'holland': { total: 219, dinner: 132, drinks: 10, parking: 77 },
  'mt-pleasant-soaring-eagle': { total: 165, dinner: 90, drinks: 8, parking: 67 },
  'new-buffalo-four-winds': { total: 50, dinner: 18, drinks: 2, parking: 30 },
  'lowell': { total: 40, dinner: 8, drinks: 1, parking: 31 },
  'saugatuck': { total: 83, dinner: 33, drinks: 18, parking: 32 },
  'battle-creek-firekeepers': { total: 118, dinner: 66, drinks: 5, parking: 47 },
  'allendale-gvsu': { total: 64, dinner: 28, drinks: 2, parking: 34 },
  'fennville-crane-orchards': { total: 33, dinner: 3, drinks: 0, parking: 30 },
  'zeeland': { total: 52, dinner: 16, drinks: 1, parking: 35 },
};

test('coverage envelope lists the 10 out-of-town cities and matches the script', async () => {
  const { COVERAGE } = await import('./refresh-places-gr.mjs');
  assert.deepEqual(feed.coverage, COVERAGE, 'feed envelope equals the script definition');
  assert.deepEqual(feed.coverage.map((c) => c.id), CITY_IDS);
  for (const c of feed.coverage) {
    assert.ok(c.name && c.rings.length >= 1, c.id);
    for (const r of c.rings) {
      assert.ok(typeof r.name === 'string' && r.name.length > 0, c.id + ' ring name');
      assert.ok(r.lat > 41 && r.lat < 46 && r.lon > -88 && r.lon < -82, c.id + ' ring is in Michigan');
      assert.ok(r.radiusM >= 2500 && r.radiusM <= 5000, c.id + ' radius 2.5-5 km');
    }
  }
});

test('every one of the 10 out-of-town cities has real dinner and parking coverage (exact per-city counts)', async () => {
  const { cityCounts } = await import('./refresh-places-gr.mjs');
  const got = Object.fromEntries(cityCounts(feed.places, feed.coverage).map(({ id, ...n }) => [id, n]));
  assert.deepEqual(got, CITY_COUNTS);
  for (const id of CITY_IDS) {
    assert.ok(got[id].dinner >= 1 && got[id].parking >= 1, id + ' has dinner and parking');
    assert.equal(got[id].total, got[id].dinner + got[id].drinks + got[id].parking, id);
  }
});

test('out-of-town places never duplicate a Grand Rapids place and only add unnamed lots up to the cap', async () => {
  const { ANON_PARKING_CAP, cityCounts } = await import('./refresh-places-gr.mjs');
  assert.equal(new Set(feed.places.map((p) => p.id)).size, feed.places.length);
  const outside = feed.places.filter((p) => !inGrBox(p));
  assert.equal(outside.length, feed.places.length - 923);
  assert.equal(outside.filter((p) => CURATED.some((k) => k in p)).length, 31, 'exactly the 31 out-of-town curated spots carry curated fields outside Grand Rapids');
  for (const c of feed.coverage) {
    const anon = feed.places.filter((p) => p.kind === 'PARKING' && /^(Public parking|Parking lot)$/.test(p.name) && c.rings.some((r) => distanceM(p.lat, p.lon, r.lat, r.lon) <= r.radiusM));
    assert.ok(anon.length <= ANON_PARKING_CAP * 4, c.id + ' unnamed lots stay bounded');
  }
  assert.equal(cityCounts(feed.places, feed.coverage).length, 10);
});

test('ring helpers: anonymous lots, selectRingPlaces cap, distance, rings-only base wins', async () => {
  const { toPlace, selectRingPlaces, distanceM: dm, inCity, buildFeed, buildRingQuery, cityCounts, withCoverage } = await import('./refresh-places-gr.mjs');
  const lot = (id, lat, lon, tags = {}) => ({ type: 'way', id, center: { lat, lon }, tags: { amenity: 'parking', ...tags } });
  assert.equal(toPlace(lot(1, 42.6, -85.6)), null, 'GR rule drops a bare unnamed lot');
  assert.equal(toPlace(lot(1, 42.6, -85.6), { anonParking: true }).name, 'Public parking');
  assert.equal(toPlace(lot(2, 42.6, -85.6, { parking: 'surface' }), { anonParking: true }).name, 'Parking lot');
  assert.equal(toPlace(lot(3, 42.6, -85.6, { parking: 'street_side' }), { anonParking: true }), null, 'street side stays out');
  assert.equal(toPlace(lot(4, 42.6, -85.6, { access: 'private' }), { anonParking: true }), null, 'private stays out');

  const city = { id: 't', name: 'T', rings: [{ name: 'r', lat: 42.6, lon: -85.6, radiusM: 3000 }] };
  assert.ok(Math.abs(dm(42.6, -85.6, 42.627, -85.6) - 3002) < 10, 'about 3 km per 0.027 deg lat');
  const els = [];
  for (let i = 0; i < 50; i++) els.push(lot(100 + i, 42.6 + i * 0.0004, -85.6)); // 50 anonymous lots, i=0 nearest
  els.push(lot(900, 42.6, -85.6, { name: 'City Ramp' }));
  els.push({ type: 'node', id: 901, lat: 42.601, lon: -85.6, tags: { amenity: 'restaurant', name: 'In' } });
  els.push({ type: 'node', id: 902, lat: 42.7, lon: -85.6, tags: { amenity: 'restaurant', name: 'Out of ring' } });
  const picked = selectRingPlaces(els, city, 5);
  assert.equal(picked.length, 5 + 2, '5 nearest anonymous + named lot + in-ring restaurant');
  assert.ok(picked.every((p) => inCity(p, city)));
  assert.ok(!picked.some((p) => p.id === 'node/902'));
  assert.deepEqual(picked.filter((p) => p.name === 'Public parking').map((p) => p.id), ['way/100', 'way/101', 'way/102', 'way/103', 'way/104']);

  // rings-only: base places win and a second run adds nothing
  const base = buildFeed([], 'https://example.test/api/interpreter', new Date('2026-12-12T20:00:00Z'), picked);
  const again = buildFeed([], 'https://example.test/api/interpreter', new Date('2026-12-12T20:00:00Z'), [...picked, ...picked]);
  assert.deepEqual(again.places, base.places);
  assert.deepEqual(base.counts, { total: 7, dinner: 1, drinks: 0, parking: 6 });
  assert.deepEqual(cityCounts(base.places, [city]), [{ id: 't', total: 7, dinner: 1, drinks: 0, parking: 6 }]);
  assert.match(buildRingQuery(city.rings), /\(around:3000,42\.6,-85\.6\)/);
  assert.deepEqual(Object.keys(withCoverage({ a: 1, bbox: [], counts: {} })), ['a', 'bbox', 'coverage', 'counts']);
});

// ---- Out-of-town curated overlay (Pepper's 31 verified spots) ----
const CITY_OF = { 'Wayland': 'wayland-gun-lake', 'Holland': 'holland', 'Mt. Pleasant': 'mt-pleasant-soaring-eagle', 'New Buffalo': 'new-buffalo-four-winds', 'Lowell': 'lowell', 'Saugatuck': 'saugatuck', 'Battle Creek': 'battle-creek-firekeepers', 'Allendale': 'allendale-gvsu', 'Fennville': 'fennville-crane-orchards', 'Zeeland': 'zeeland' };

test('out-of-town overlay is committed verbatim: 31 entries across all 10 cities (20 OSM ids, 11 curated/ ids; 2 of those are existing OSM places)', () => {
  assert.equal(crypto.createHash('sha1').update(ootRaw).digest('hex'), OOT_OVERLAY_SHA1);
  assert.equal(ootOverlay.schemaVersion, 1);
  assert.equal(ootOverlay.entries.length, 31);
  assert.equal(new Set(ootOverlay.entries.map((e) => e.id)).size, 31);
  assert.equal(ootOverlay.entries.filter((e) => e.id.startsWith('curated/')).length, 11);
  assert.deepEqual([...new Set(ootOverlay.entries.map((e) => CITY_OF[e.city]))].sort(), [...CITY_IDS].sort(), 'every city has curated spots');
  const grIds = new Set(overlay.entries.map((e) => e.id));
  assert.ok(ootOverlay.entries.every((e) => !grIds.has(e.id)), 'no overlap with the Grand Rapids overlay');
});

test('all 31 out-of-town curated entries are in the feed with their curated fields (22 on OSM places, 9 added)', async () => {
  const { CURATED_ALIASES } = await import('./refresh-places-gr.mjs');
  assert.deepEqual(CURATED_ALIASES, { 'curated/allendale/main-st-pub-allendale': 'way/555303914', 'curated/battle-creek/territorial-brewing-company': 'way/758205756' });
  let added = 0;
  for (const e of ootOverlay.entries) {
    const id = CURATED_ALIASES[e.id] || e.id;
    const p = byId.get(id);
    assert.ok(p, id + ' is in the feed');
    for (const k of CURATED) assert.deepEqual(p[k], e[k], id + ' ' + k);
    assert.ok(!('mergeNote' in p) && !('city' in p) && !('nearVenue' in p), id + ' optional overlay metadata is not copied');
    if (id.startsWith('curated/')) {
      added++;
      assert.deepEqual(Object.keys(p), ['id', 'name', 'lat', 'lon', 'kind', 'amenity', 'openingHours', 'phone', 'website', 'cuisine', 'address', ...CURATED], id + ' standard place shape');
      assert.deepEqual([p.name, p.lat, p.lon, p.kind, p.amenity, p.website, p.address], [e.name, e.lat, e.lon, e.kind, e.amenity, e.website, e.address]);
      assert.deepEqual([p.openingHours, p.phone, p.cuisine], [null, null, null]);
      const c = feed.coverage.find((x) => x.id === CITY_OF[e.city]);
      assert.ok(c.rings.some((r) => distanceM(p.lat, p.lon, r.lat, r.lon) <= r.radiusM), id + ' lies inside its city rings');
    }
  }
  assert.equal(added, 9);
  assert.equal(feed.places.filter(isCuratedPlace).length, 9);
});

test('curated/ places never duplicate an OSM place (same name within 150 m)', () => {
  const norm = (n) => n.toLowerCase().split(' - ')[0].replace(/\bstreet\b/g, 'st').replace(/[^a-z0-9]/g, '');
  for (const c of feed.places.filter(isCuratedPlace)) {
    for (const p of feed.places) {
      if (isCuratedPlace(p) || p.kind === 'PARKING') continue;
      if (distanceM(c.lat, c.lon, p.lat, p.lon) < 150) assert.notEqual(norm(c.name), norm(p.name), c.id + ' duplicates ' + p.id);
    }
  }
});

test('parseOutOfTownOverlay and mergeAllCurated: validation, idempotency, stale curated/ places dropped', async () => {
  const { parseOutOfTownOverlay, mergeAllCurated, buildFeed } = await import('./refresh-places-gr.mjs');
  const base = { id: 'curated/x/y', name: 'N', kind: 'DINNER', amenity: 'restaurant', lat: 42.9, lon: -85.6, address: '1 Main St', website: 'https://x.test', summary: 'S', knownFor: [{ item: 'i', note: 'n' }], curatedSource: 'https://x.test', curatedAt: '2026-12-12' };
  const wrap = (e) => ({ schemaVersion: 1, entries: [e] });
  assert.equal(parseOutOfTownOverlay(wrap(base)).length, 1);
  assert.throws(() => parseOutOfTownOverlay({ schemaVersion: 2, entries: [] }), /schemaVersion/);
  assert.throws(() => parseOutOfTownOverlay({ schemaVersion: 1, entries: [base, base] }), /duplicate/);
  assert.throws(() => parseOutOfTownOverlay(wrap({ ...base, id: 'Curated/X' })), /bad id/);
  assert.throws(() => parseOutOfTownOverlay(wrap({ ...base, kind: 'PARKING' })), /kind/);
  assert.throws(() => parseOutOfTownOverlay(wrap({ ...base, amenity: 'pub' })), /amenity/);
  assert.throws(() => parseOutOfTownOverlay(wrap({ ...base, lat: null })), /lat\/lon/);
  assert.throws(() => parseOutOfTownOverlay(wrap({ ...base, address: '' })), /address/);
  assert.throws(() => parseOutOfTownOverlay(wrap({ ...base, website: 'ftp://x' })), /website/);
  assert.throws(() => parseOutOfTownOverlay(wrap({ ...base, knownFor: [] })), /knownFor/);

  const feed0 = buildFeed([{ type: 'node', id: 1, lat: 42.9, lon: -85.6, tags: { amenity: 'bar', name: 'Zed Bar' } }], 'https://example.test/api/interpreter', new Date('2026-12-12T20:00:00Z'));
  const osmEntry = { id: 'node/1', name: 'Zed Bar', summary: 'Z', knownFor: [{ item: 'a', note: 'b' }], curatedSource: 'https://z.test', curatedAt: '2026-12-12' };
  const entries = parseOutOfTownOverlay({ schemaVersion: 1, entries: [osmEntry, base] });
  const once = mergeAllCurated(feed0, [], entries);
  assert.deepEqual([once.matched, once.added, once.curatedTotal], [1, 1, 2]);
  assert.deepEqual(once.feed.counts, { total: 2, dinner: 1, drinks: 1, parking: 0 });
  assert.equal(JSON.stringify(mergeAllCurated(once.feed, [], entries).feed), JSON.stringify(once.feed));
  const dropped = mergeAllCurated(once.feed, [], entries.slice(0, 1));
  assert.deepEqual(dropped.feed.places.map((p) => p.id), ['node/1'], 'a curated/ place removed from the overlay disappears');
  assert.throws(() => mergeAllCurated(feed0, [osmEntry], entries), /overlap/);
});

// ---- duplicate cleanup + full-coverage bbox (2026-12-12) ----
const SEEN_TWINS = [
  ['node/3187347118', 'way/1315791491', 'El Rancho'],
  ['node/14144394201', 'node/14152348901', 'KCM'],
  ['node/1005841963', 'node/5655147523', 'That Early Bird'],
  ['node/3187349771', 'way/1315791493', "Jimmy John's"],
  ['node/11967927149', 'way/1445926919', 'Taco Bell'],
];
const norm = (n) => n.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');

test('no same-name dinner/drinks twins within 30 m; El Rancho, KCM and That Early Bird each appear once', () => {
  const food = feed.places.filter((p) => p.kind !== 'PARKING' && !isCuratedPlace(p));
  for (let i = 0; i < food.length; i++) {
    for (let j = i + 1; j < food.length; j++) {
      if (food[i].kind === food[j].kind && norm(food[i].name) === norm(food[j].name)) {
        assert.ok(distanceM(food[i].lat, food[i].lon, food[j].lat, food[j].lon) > 30, 'twins: ' + food[i].id + ' / ' + food[j].id + ' ' + food[i].name);
      }
    }
  }
  for (const n of ['El Rancho', 'KCM', 'That Early Bird']) assert.equal(feed.places.filter((p) => p.name === n).length, 1, n);
  const ids = new Set(feed.places.map((p) => p.id));
  for (const [a, b] of SEEN_TWINS) assert.ok(ids.has(a) !== ids.has(b), 'exactly one of ' + a + ' / ' + b + ' remains');
  assert.equal(new Set(feed.places.map((p) => p.id)).size, feed.places.length, 'ids unique');
});

test('85/85 curated highlights are intact after the dedupe and the overlays reference no dropped id', () => {
  const ids = new Set(feed.places.map((p) => p.id));
  const gr = JSON.parse(fs.readFileSync(OVERLAY, 'utf8')).entries;
  const oot = JSON.parse(fs.readFileSync(OOT_OVERLAY, 'utf8')).entries;
  for (const e of gr) assert.ok(ids.has(e.id), 'GR overlay id present ' + e.id);
  assert.equal(gr.length, 54);
  assert.equal(oot.length, 31);
  assert.equal(feed.places.filter((p) => p.summary && Array.isArray(p.knownFor) && p.knownFor.length && p.curatedSource && p.curatedAt).length, 85);
});

test('top-level bbox spans the whole West/Central MI coverage: every place and every ring lies inside it', async () => {
  const { feedBbox, COVERAGE } = await import('./refresh-places-gr.mjs');
  const [s, w, n, e] = feed.bbox;
  assert.ok(s < GR_BBOX[0] && w < GR_BBOX[1] && n > GR_BBOX[2] && e > GR_BBOX[3], 'wider than the Grand Rapids box on every side');
  for (const p of feed.places) assert.ok(p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e, p.id + ' inside bbox');
  for (const c of COVERAGE) for (const r of c.rings) assert.ok(r.lat - r.radiusM / 111320 >= s && r.lat + r.radiusM / 111320 <= n && r.lon >= w && r.lon <= e, r.name + ' ring inside bbox');
  assert.deepEqual(feedBbox(feed.places), feed.bbox, 'bbox is exactly what the script computes');
  assert.deepEqual(feedBbox([]).length, 4);
});

test('dedupeNearby: prefers overlay-referenced, then richer, then lower id; fills nulls; keeps both overlay twins; ignores parking and distant stores', async () => {
  const { dedupeNearby } = await import('./refresh-places-gr.mjs');
  const mk = (id, extra = {}, lat = 42.9) => ({ id, name: 'Test Cafe', lat, lon: -85.6, kind: 'DINNER', amenity: 'cafe', openingHours: null, phone: null, website: null, cuisine: null, address: null, ...extra });
  const a = mk('node/1');
  const b = mk('way/2', { website: 'https://x.test/' });
  let out = dedupeNearby([a, b]);
  assert.deepEqual(out.places.map((p) => p.id), ['way/2'], 'richer wins');
  assert.equal(out.dropped[0].id, 'node/1');
  out = dedupeNearby([a, b], new Set(['node/1']));
  assert.deepEqual(out.places.map((p) => p.id), ['node/1']);
  assert.equal(out.places[0].website, 'https://x.test/', 'null field filled from the dropped twin');
  out = dedupeNearby([b, a]);
  assert.deepEqual(out.places.map((p) => p.id), ['way/2'], 'order independent');
  const warns = [];
  out = dedupeNearby([a, b], new Set(['node/1', 'way/2']), (m) => warns.push(m));
  assert.equal(out.places.length, 2);
  assert.equal(warns.length, 1);
  assert.equal(dedupeNearby([a, mk('node/3', {}, 42.9005)]).places.length, 2, '55 m apart = two stores');
  assert.equal(dedupeNearby([{ ...a, kind: 'PARKING', amenity: 'parking' }, { ...mk('node/4'), kind: 'PARKING', amenity: 'parking' }]).places.length, 2, 'parking lots can share a name');
  const once = dedupeNearby([a, b]).places;
  assert.deepEqual(dedupeNearby(once).places, once, 'idempotent');
});
