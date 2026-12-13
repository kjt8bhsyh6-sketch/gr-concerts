#!/usr/bin/env node
// Refresh places-gr.json: a cached, public places feed (dinner, drinks, parking) for the GR Happenings apps:
// the Grand Rapids metro box plus local coverage rings around the 10 out-of-town venue cities,
// built from live OpenStreetMap data via the Overpass API. Zero dependencies (Node 18+).
//
//   node scripts/refresh-places-gr.mjs [--out places-gr.json] [--endpoint https://.../api/interpreter] [--overlay data/places-gr-curated-overlay.json]
// Out-of-town curated overlay (data/out-of-town-curated-places.json): 31 verified spots in the 10 cities. 20 match OSM places by exact id
// (curated fields are merged on, like the Grand Rapids overlay); the rest are "curated/<city>/<slug>" places added with their own verified
// name/coordinates/address (same place shape as every other record). Both overlays are applied on every run, deterministically.
//   node scripts/refresh-places-gr.mjs --rings-only [--out ...]   (keep the places already in the file verbatim, fetch only the out-of-town rings and add new ids)
// Every run also (1) removes same-name nearby duplicates of one business (an OSM node plus the way/node for the same place, <= 30 m, dinner/drinks only;
// the record a curated overlay points at wins, else the richer record, else the lower id; null fields are filled from the dropped twin) and
// (2) sets the top-level bbox to the envelope of the Grand Rapids query box, every coverage ring and every place.
//   node scripts/refresh-places-gr.mjs --merge-only [--out places-gr.json] [--overlay ...]   (no network: re-merge the overlay into the existing file)
//
// Curated overlay (data/places-gr-curated-overlay.json): hand-verified summary / knownFor / curatedSource / curatedAt
// for some places, matched by exact OSM id and merged onto every refresh. Curated fields always win; the overlay file is read-only here.
//
// Place data (c) OpenStreetMap contributors, ODbL 1.0 - https://www.openstreetmap.org/copyright
// Run weekly (see docs/places-gr.md). Never invents data: every field is copied from an OSM tag.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USER_AGENT = 'GRHappenings/1.0 (+https://grhappenings.com)';
const ENDPOINTS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
];
const PACE_MS = 3000; // polite pause between Overpass requests
// [south, west, north, east] - Greater Grand Rapids metro (downtown, Bridge St, Wealthy St, Eastown,
// Studio Park, Meijer Gardens, Van Andel Arena, 20 Monroe, The Intersection, DeVos, ...).
// This is the Overpass query box only; the feed's top-level bbox is feedBbox() below (the whole West/Central MI coverage).
export const BBOX = [42.85, -85.82, 43.08, -85.48];
// Out-of-town coverage: one entry per venue city; each ring is a circle (center lat/lon, radius in metres) chosen to cover the
// venue(s) plus the nearest town dining/parking. Centers come from OSM (venue ways/nodes and town centers); radii are 2.5-5 km.
export const COVERAGE = [
  { id: 'wayland-gun-lake', name: 'Wayland / Gun Lake Casino Resort', rings: [
    { name: 'Gun Lake Casino Resort', lat: 42.6317, lon: -85.6558, radiusM: 3500 },
    { name: 'Downtown Wayland', lat: 42.6745, lon: -85.6458, radiusM: 3000 },
    { name: 'Gun Lake east shore (M-179)', lat: 42.6235, lon: -85.529, radiusM: 3500 } ] },
  { id: 'holland', name: 'Holland', rings: [
    { name: 'Downtown Holland (Park Theatre, Knickerbocker, Civic Center, Miller Center, 8th Street, Windmill Island)', lat: 42.7878, lon: -86.1062, radiusM: 5000 } ] },
  { id: 'mt-pleasant-soaring-eagle', name: 'Mt. Pleasant / Soaring Eagle Casino & Resort', rings: [
    { name: 'Soaring Eagle Casino & Resort', lat: 43.6082, lon: -84.7131, radiusM: 3500 },
    { name: 'Downtown Mt. Pleasant', lat: 43.5976, lon: -84.7668, radiusM: 3500 } ] },
  { id: 'new-buffalo-four-winds', name: 'New Buffalo / Four Winds Silver Creek Event Center', rings: [
    { name: 'Four Winds Casino New Buffalo', lat: 41.7818, lon: -86.7086, radiusM: 3000 },
    { name: 'Downtown New Buffalo', lat: 41.7953, lon: -86.7445, radiusM: 3000 } ] },
  { id: 'lowell', name: 'Lowell', rings: [
    { name: 'Downtown Lowell', lat: 42.9336, lon: -85.3419, radiusM: 3500 } ] },
  { id: 'saugatuck', name: 'Saugatuck / Douglas', rings: [
    { name: 'Downtown Saugatuck and Douglas', lat: 42.649, lon: -86.2025, radiusM: 4000 } ] },
  { id: 'battle-creek-firekeepers', name: 'Battle Creek / FireKeepers Casino Event Center', rings: [
    { name: 'FireKeepers Casino Hotel', lat: 42.2972, lon: -85.0755, radiusM: 4000 },
    { name: 'Downtown Battle Creek', lat: 42.3193, lon: -85.1824, radiusM: 4000 },
    { name: 'Downtown Marshall', lat: 42.2721, lon: -84.9642, radiusM: 3000 },
    { name: 'Springfield (east Battle Creek)', lat: 42.3255, lon: -85.259, radiusM: 2500 } ] },
  { id: 'allendale-gvsu', name: 'Allendale / GVSU Haas Center for Performing Arts', rings: [
    { name: 'GVSU Allendale campus', lat: 42.9645, lon: -85.8885, radiusM: 4000 },
    { name: 'Allendale (Lake Michigan Dr)', lat: 42.9728, lon: -85.955, radiusM: 2500 } ] },
  { id: 'fennville-crane-orchards', name: 'Fennville / Crane Orchards', rings: [
    { name: 'Crane Orchards', lat: 42.5917, lon: -86.1392, radiusM: 3500 },
    { name: 'Downtown Fennville', lat: 42.5941, lon: -86.1046, radiusM: 3000 } ] },
  { id: 'zeeland', name: 'Zeeland', rings: [
    { name: 'Downtown Zeeland (Second Reformed Church)', lat: 42.8123, lon: -86.0165, radiusM: 3500 } ] },
];
// Every ring must return at least this much or the refresh refuses to write (bad Overpass answer).
const MIN_CITY_COUNTS = { DINNER: 1, PARKING: 1 };
const ATTRIBUTION = 'Place data \u00a9 OpenStreetMap contributors (ODbL)';
const ATTRIBUTION_URL = 'https://www.openstreetmap.org/copyright';
const REQUEST_TIMEOUT_MS = 120000;
const ATTEMPTS_PER_ENDPOINT = 2;
const RETRY_DELAY_MS = 4000;
export const CURATED_FIELDS = ['summary', 'knownFor', 'curatedSource', 'curatedAt'];
export const DEFAULT_OVERLAY = 'data/places-gr-curated-overlay.json';
export const DEFAULT_OOT_OVERLAY = 'data/out-of-town-curated-places.json';
// A "curated/..." entry that is really an existing OSM place (same business, within ~50 m): attach to the OSM record instead of adding a duplicate.
export const CURATED_ALIASES = {
  'curated/allendale/main-st-pub-allendale': 'way/555303914', // OSM "Main Street Pub", Allendale
  'curated/battle-creek/territorial-brewing-company': 'way/758205756', // OSM "Territorial Brewing Company", Springfield (appeared once the Springfield ring was added)
};
const CURATED_ID = /^curated\/[a-z0-9-]+\/[a-z0-9-]+$/;
// Refuse to overwrite a good file with a thin or broken answer.
const MIN_COUNTS = { DINNER: 200, DRINKS: 40, PARKING: 100 };

const DINNER_AMENITIES = new Set(['restaurant', 'cafe', 'fast_food', 'food_court']);
const DRINKS_AMENITIES = new Set(['bar', 'pub', 'biergarten', 'nightclub']);
const DRINKS_CRAFTS = new Set(['brewery', 'winery', 'distillery', 'cidery']);
// Parking we cannot actually use as a visitor.
const BLOCKED_ACCESS = new Set(['private', 'no', 'customers', 'employees', 'permit', 'residents', 'delivery']);

// Overpass area filter: a bbox "(s,w,n,e)" or a ring "(around:radius,lat,lon)".
const areaOf = (area) => Array.isArray(area) ? '(' + area.join(',') + ')' : '(around:' + area.radiusM + ',' + area.lat + ',' + area.lon + ')';

function placesQuery(areas) {
  let body = '';
  for (const a of areas) {
    const f = areaOf(a);
    body += 'nwr["amenity"~"^(restaurant|cafe|fast_food|food_court|bar|pub|biergarten|nightclub)$"]["name"]' + f + ';' +
      'nwr["amenity"="parking"]' + f + ';' +
      'nwr["craft"~"^(brewery|winery|distillery|cidery)$"]["name"]' + f + ';';
  }
  return '[out:json][timeout:180];(' + body + ');out center tags;';
}

export function buildQuery(bbox = BBOX) {
  return placesQuery([bbox]);
}

// One query for all rings of one city (a union of "around" circles).
export function buildRingQuery(rings) {
  return placesQuery(rings);
}

const clean = (v) => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s ? s : null;
};
const round6 = (n) => Math.round(n * 1e6) / 1e6;

export function buildAddress(tags) {
  const street = clean(tags['addr:street']);
  const num = clean(tags['addr:housenumber']);
  if (!street) return null; // a bare city/state is not an address
  const line1 = [num, street].filter(Boolean).join(' ');
  const state = clean(tags['addr:state']);
  const zip = clean(tags['addr:postcode']);
  const stateZip = [state, zip].filter(Boolean).join(' ');
  return [line1, clean(tags['addr:city']), stateZip || null].filter(Boolean).join(', ');
}

function parkingName(tags) {
  const name = clean(tags.name);
  if (name) return name;
  const operator = clean(tags.operator);
  const type = (clean(tags.parking) || '').toLowerCase();
  const label = type === 'multi-storey' || type === 'underground' ? 'Parking ramp'
    : type === 'surface' ? 'Parking lot'
    : type === 'street_side' || type === 'lane' ? 'Street parking' : 'Public parking';
  return operator ? operator + ' ' + label : label;
}

// One Overpass element -> one feed record, or null if it does not belong in the feed.
// opts.anonParking keeps unnamed, operator-less lots (OSM small-town lots are almost never named); ring selection caps them.
export function toPlace(el, opts = {}) {
  const tags = el.tags;
  if (!tags) return null;
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const amenity = clean(tags.amenity)?.toLowerCase();
  const craft = clean(tags.craft)?.toLowerCase();

  let kind = null;
  let kindLabel = null;
  if (amenity && DINNER_AMENITIES.has(amenity)) { kind = 'DINNER'; kindLabel = amenity; }
  else if (amenity && DRINKS_AMENITIES.has(amenity)) { kind = 'DRINKS'; kindLabel = amenity; }
  else if (amenity === 'parking') { kind = 'PARKING'; kindLabel = 'parking'; }
  else if (craft && DRINKS_CRAFTS.has(craft)) { kind = 'DRINKS'; kindLabel = craft; }
  if (!kind) return null;

  let name;
  if (kind === 'PARKING') {
    const access = (clean(tags.access) || '').toLowerCase();
    if (BLOCKED_ACCESS.has(access)) return null;
    const ptype = (clean(tags.parking) || '').toLowerCase();
    // Skip on-street/driveway fragments and unnamed anonymous surface lots: not useful and they bloat the feed.
    if (['street_side', 'lane', 'layby', 'rooftop'].includes(ptype) && !clean(tags.name)) return null;
    if (!opts.anonParking && !clean(tags.name) && !clean(tags.operator) && !['multi-storey', 'underground'].includes(ptype)) return null;
    name = parkingName(tags);
  } else {
    name = clean(tags.name);
    if (!name) return null;
  }

  return {
    id: el.type + '/' + el.id,
    name,
    lat: round6(lat),
    lon: round6(lon),
    kind,
    amenity: kindLabel,
    openingHours: clean(tags.opening_hours),
    phone: clean(tags.phone) ?? clean(tags['contact:phone']),
    website: clean(tags.website) ?? clean(tags['contact:website']),
    cuisine: kind === 'DINNER' ? clean(tags.cuisine) : null,
    address: buildAddress(tags),
  };
}

// `basePlaces` (already-built records, e.g. the existing feed in --rings-only mode) win over new elements with the same id.
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const sortPlaces = (places) => [...places].sort((a, b) =>
  cmpStr(a.kind, b.kind) || cmpStr(a.name.toLowerCase(), b.name.toLowerCase()) || cmpStr(a.id, b.id));
export function countsOf(places) {
  const counts = { total: places.length, dinner: 0, drinks: 0, parking: 0 };
  for (const p of places) counts[p.kind.toLowerCase()]++;
  return counts;
}

export function buildFeed(elements, source, now = new Date(), basePlaces = []) {
  const byId = new Map();
  for (const p of basePlaces) if (!byId.has(p.id)) byId.set(p.id, p);
  for (const el of elements) {
    const p = toPlace(el);
    if (p && !byId.has(p.id)) byId.set(p.id, p);
  }
  const places = sortPlaces([...byId.values()]);
  const counts = countsOf(places);
  return {
    schemaVersion: 1,
    generatedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    attribution: ATTRIBUTION,
    attributionUrl: ATTRIBUTION_URL,
    source,
    bbox: BBOX,
    coverage: COVERAGE,
    counts,
    places,
  };
}

const toRad = (d) => (d * Math.PI) / 180;
export function distanceM(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

export const inRing = (p, ring) => distanceM(p.lat, p.lon, ring.lat, ring.lon) <= ring.radiusM;
export const inCity = (p, city) => city.rings.some((r) => inRing(p, r));

// Envelope key order is fixed (see the tests): coverage sits right after bbox. Pure.
export function withCoverage(feed) {
  const out = {};
  for (const [k, v] of Object.entries(feed)) {
    if (k === 'coverage') continue;
    out[k] = v;
    if (k === 'bbox') out.coverage = COVERAGE;
  }
  return out;
}

// Cap on unnamed lots kept per out-of-town city (the nearest to the ring centers win), so small towns stay compact.
export const ANON_PARKING_CAP = 30;

// Overpass elements for one city -> feed places inside its rings: everything toPlace() accepts, plus the nearest
// ANON_PARKING_CAP unnamed lots (small towns tag lots as bare amenity=parking, so the GR rule would leave them with none).
export function selectRingPlaces(elements, city, cap = ANON_PARKING_CAP) {
  const named = new Map();
  const anon = new Map();
  for (const el of elements) {
    const strict = toPlace(el);
    const p = strict || toPlace(el, { anonParking: true });
    if (!p || !inCity(p, city)) continue;
    (strict ? named : anon).set(p.id, p);
  }
  const near = (p) => Math.min(...city.rings.map((r) => distanceM(p.lat, p.lon, r.lat, r.lon)));
  const keep = [...anon.values()]
    .sort((a, b) => near(a) - near(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, cap);
  return [...named.values(), ...keep];
}

// Top-level bbox [south, west, north, east]: the envelope of the Grand Rapids query box, every coverage ring and every place,
// rounded outward to 3 decimals (~110 m) so it always contains them. Pure and deterministic.
export function feedBbox(places, coverage = COVERAGE, base = BBOX) {
  let [s, w, n, e] = base;
  for (const c of coverage) {
    for (const r of c.rings) {
      const dLat = r.radiusM / 111320;
      const dLon = r.radiusM / (111320 * Math.cos(toRad(r.lat)));
      s = Math.min(s, r.lat - dLat); n = Math.max(n, r.lat + dLat);
      w = Math.min(w, r.lon - dLon); e = Math.max(e, r.lon + dLon);
    }
  }
  for (const p of places) {
    s = Math.min(s, p.lat); n = Math.max(n, p.lat);
    w = Math.min(w, p.lon); e = Math.max(e, p.lon);
  }
  const down = (v) => Math.floor(v * 1000 + 1e-6) / 1000;
  const up = (v) => Math.ceil(v * 1000 - 1e-6) / 1000;
  return [down(s), down(w), up(n), up(e)];
}

// Same business listed twice by OSM (a node plus the way/node for the same shop, or two nodes): same normalised name and kind
// (dinner/drinks only; parking lots legitimately share names) within DUPLICATE_RADIUS_M. Keeps one record per business:
// 1) a record a curated overlay points at (preferIds), 2) the one with more filled fields, 3) the lower id. Null fields on the
// kept record are filled from the dropped twin (the same OSM tags, never invented). Two overlay-referenced twins are both kept (warned).
// Deterministic, idempotent, order-independent. Returns { places, dropped: [{ id, keptId, name, distanceM }] }.
export const DUPLICATE_RADIUS_M = 30;
const FILL_FIELDS = ['openingHours', 'phone', 'website', 'cuisine', 'address'];
const nameKey = (n) => String(n || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const richness = (p) => FILL_FIELDS.filter((k) => p[k] !== null && p[k] !== undefined && p[k] !== '').length;
export function dedupeNearby(places, preferIds = new Set(), warn = () => {}) {
  const groups = new Map();
  for (const p of places) {
    if (p.kind === 'PARKING' || CURATED_ID.test(p.id)) continue;
    const key = p.kind + '|' + nameKey(p.name);
    if (!nameKey(p.name)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const dropped = new Map();
  const patched = new Map();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const ranked = [...members].sort((a, b) => (preferIds.has(b.id) - preferIds.has(a.id)) || (richness(b) - richness(a)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const kept = [];
    for (const p of ranked) {
      const twin = kept.find((k) => distanceM(p.lat, p.lon, k.lat, k.lon) <= DUPLICATE_RADIUS_M);
      if (!twin) { kept.push(p); continue; }
      if (preferIds.has(p.id) && preferIds.has(twin.id)) { warn('duplicate pair both in a curated overlay, kept both: ' + twin.id + ' / ' + p.id); kept.push(p); continue; }
      dropped.set(p.id, { id: p.id, keptId: twin.id, name: p.name, distanceM: Math.round(distanceM(p.lat, p.lon, twin.lat, twin.lon)) });
      const fill = FILL_FIELDS.filter((k) => (twin[k] === null || twin[k] === undefined) && p[k] !== null && p[k] !== undefined);
      if (fill.length) patched.set(twin.id, { ...(patched.get(twin.id) || {}), ...Object.fromEntries(fill.map((k) => [k, p[k]])) });
    }
  }
  const out = places.filter((p) => !dropped.has(p.id)).map((p) => (patched.has(p.id) ? { ...p, ...patched.get(p.id) } : p));
  return { places: out, dropped: [...dropped.values()].sort((a, b) => (a.id < b.id ? -1 : 1)) };
}

// Per coverage city: how many feed places fall inside any of its rings, by kind.
export function cityCounts(places, coverage = COVERAGE) {
  return coverage.map((c) => {
    const inside = places.filter((p) => inCity(p, c));
    const n = (k) => inside.filter((p) => p.kind === k).length;
    return { id: c.id, total: inside.length, dinner: n('DINNER'), drinks: n('DRINKS'), parking: n('PARKING') };
  });
}

// Validate the curated overlay ({ schemaVersion: 1, entries: [{ id, name, summary, knownFor, curatedSource, curatedAt }] }).
export function parseOverlay(json) {
  if (!json || json.schemaVersion !== 1 || !Array.isArray(json.entries)) {
    throw new Error('Curated overlay: expected { schemaVersion: 1, entries: [...] }');
  }
  const seen = new Set();
  for (const e of json.entries) {
    if (!e || typeof e.id !== 'string' || !/^(node|way|relation)\/\d+$/.test(e.id)) throw new Error('Curated overlay: bad id ' + JSON.stringify(e && e.id));
    if (seen.has(e.id)) throw new Error('Curated overlay: duplicate id ' + e.id);
    seen.add(e.id);
    for (const k of ['summary', 'curatedSource', 'curatedAt']) {
      if (typeof e[k] !== 'string' || !e[k].trim()) throw new Error('Curated overlay: ' + e.id + ' missing ' + k);
    }
    if (!Array.isArray(e.knownFor) || !e.knownFor.length) throw new Error('Curated overlay: ' + e.id + ' knownFor must be a non-empty array');
  }
  return json.entries;
}

export function readOverlay(file) {
  return parseOverlay(JSON.parse(readFileSync(file, 'utf8')));
}

// Merge curated fields onto places by exact id. Pure: returns a new feed and never mutates the overlay entries.
// Curated fields always win over anything already on the place (stale curated data is dropped first, so the result
// depends only on the overlay and the base OSM fields). Non-curated places are returned unchanged.
// Reports (through warn) overlay ids missing from the feed and name mismatches; never invents places.
export function mergeCurated(feed, overlayEntries, warn = () => {}) {
  const byId = new Map(overlayEntries.map((e) => [e.id, e]));
  const present = new Set();
  const byKind = {};
  const places = feed.places.map((p) => {
    const e = byId.get(p.id);
    if (!e) return stripCurated(p);
    present.add(p.id);
    byKind[p.kind] = (byKind[p.kind] || 0) + 1;
    if (e.name && e.name !== p.name) warn('name mismatch for ' + p.id + ': overlay "' + e.name + '" vs OSM "' + p.name + '" (merged by id)');
    const base = Object.fromEntries(Object.entries(p).filter(([k]) => !CURATED_FIELDS.includes(k)));
    return { ...base, summary: e.summary, knownFor: structuredClone(e.knownFor), curatedSource: e.curatedSource, curatedAt: e.curatedAt };
  });
  const missing = overlayEntries.map((e) => e.id).filter((id) => !present.has(id));
  for (const id of missing) warn('overlay id not in the OSM set (skipped): ' + id);
  return { feed: { ...feed, places }, matched: present.size, missing, byKind };
}

// Validate the out-of-town overlay: like parseOverlay, but ids may also be "curated/<city>/<slug>" (a place we add), and then the
// entry must carry the full place (name, kind, amenity, lat, lon, address, website). Optional metadata (city, nearVenue, mergeNote) is ignored.
export function parseOutOfTownOverlay(json) {
  if (!json || json.schemaVersion !== 1 || !Array.isArray(json.entries)) {
    throw new Error('Out-of-town overlay: expected { schemaVersion: 1, entries: [...] }');
  }
  const seen = new Set();
  for (const e of json.entries) {
    const id = e && e.id;
    const osm = typeof id === 'string' && /^(node|way|relation)\/\d+$/.test(id);
    if (!osm && !(typeof id === 'string' && CURATED_ID.test(id))) throw new Error('Out-of-town overlay: bad id ' + JSON.stringify(id));
    if (seen.has(id)) throw new Error('Out-of-town overlay: duplicate id ' + id);
    seen.add(id);
    for (const k of ['summary', 'curatedSource', 'curatedAt']) {
      if (typeof e[k] !== 'string' || !e[k].trim()) throw new Error('Out-of-town overlay: ' + id + ' missing ' + k);
    }
    if (!Array.isArray(e.knownFor) || !e.knownFor.length) throw new Error('Out-of-town overlay: ' + id + ' knownFor must be a non-empty array');
    if (osm || CURATED_ALIASES[id]) continue;
    if (typeof e.name !== 'string' || !e.name.trim()) throw new Error('Out-of-town overlay: ' + id + ' missing name');
    if (!['DINNER', 'DRINKS'].includes(e.kind)) throw new Error('Out-of-town overlay: ' + id + ' kind must be DINNER or DRINKS');
    const ok = e.kind === 'DINNER' ? DINNER_AMENITIES : new Set([...DRINKS_AMENITIES, ...DRINKS_CRAFTS]);
    if (!ok.has(e.amenity)) throw new Error('Out-of-town overlay: ' + id + ' amenity ' + e.amenity + ' not valid for ' + e.kind);
    if (!Number.isFinite(e.lat) || !Number.isFinite(e.lon)) throw new Error('Out-of-town overlay: ' + id + ' needs lat/lon');
    if (typeof e.address !== 'string' || !e.address.trim()) throw new Error('Out-of-town overlay: ' + id + ' missing address');
    if (e.website != null && !/^https?:\/\//i.test(e.website)) throw new Error('Out-of-town overlay: ' + id + ' bad website');
  }
  return json.entries;
}

export function readOutOfTownOverlay(file) {
  return parseOutOfTownOverlay(JSON.parse(readFileSync(file, 'utf8')));
}

// Apply BOTH overlays. Pure and idempotent: every earlier "curated/..." place is dropped first, OSM places get curated fields from the
// Grand Rapids overlay and from the out-of-town entries with an OSM id (or an alias), and the remaining "curated/..." entries are
// added as new places in the standard 11-field shape plus the four curated fields. Sorted and recounted like buildFeed.
export function mergeAllCurated(feed, grEntries, ootEntries, warn = () => {}) {
  const grIds = new Set(grEntries.map((e) => e.id));
  const osmEntries = [];
  const adds = [];
  for (const e of ootEntries) {
    const target = CURATED_ALIASES[e.id] || (CURATED_ID.test(e.id) ? null : e.id);
    if (target === null) { adds.push(e); continue; }
    if (grIds.has(target)) throw new Error('Overlays overlap on ' + target);
    const { summary, knownFor, curatedSource, curatedAt } = e;
    osmEntries.push({ id: target, name: CURATED_ALIASES[e.id] ? undefined : e.name, summary, knownFor, curatedSource, curatedAt });
  }
  const preferIds = new Set([...grEntries, ...osmEntries].map((e) => e.id));
  const deduped = dedupeNearby(feed.places.filter((p) => !CURATED_ID.test(p.id)), preferIds, warn);
  for (const d of deduped.dropped) warn('duplicate dropped: ' + d.id + ' "' + d.name + '" (kept ' + d.keptId + ', ' + d.distanceM + ' m)');
  const base = { ...feed, places: deduped.places };
  const merged = mergeCurated(base, [...grEntries, ...osmEntries], warn);
  const have = new Set(merged.feed.places.map((p) => p.id));
  const added = adds.map((e) => {
    if (have.has(e.id)) throw new Error('Curated place id collides with an OSM id: ' + e.id);
    return {
      id: e.id, name: e.name.trim(), lat: round6(e.lat), lon: round6(e.lon), kind: e.kind, amenity: e.amenity,
      openingHours: null, phone: null, website: clean(e.website), cuisine: null, address: e.address.trim(),
      summary: e.summary, knownFor: structuredClone(e.knownFor), curatedSource: e.curatedSource, curatedAt: e.curatedAt,
    };
  });
  const places = sortPlaces([...merged.feed.places, ...added]);
  return {
    feed: { ...merged.feed, bbox: feedBbox(places), counts: countsOf(places), places },
    duplicatesDropped: deduped.dropped,
    matched: merged.matched, missing: merged.missing, byKind: merged.byKind,
    added: added.length, curatedTotal: merged.matched + added.length,
  };
}

// A place that is not in the overlay carries no curated fields (drops stale ones if the overlay entry was removed).
function stripCurated(p) {
  if (!CURATED_FIELDS.some((k) => k in p)) return p;
  return Object.fromEntries(Object.entries(p).filter(([k]) => !CURATED_FIELDS.includes(k)));
}

// Compact, one place per line: small file, readable diffs.
export function serialize(feed) {
  const { places, ...head } = feed;
  const headJson = JSON.stringify(head).slice(0, -1);
  return headJson + ',"places":[\n' + places.map((p) => JSON.stringify(p)).join(',\n') + '\n]}\n';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let lastGood = null; // try the mirror that last answered first
async function queryOverpass(endpoints0, query = buildQuery()) {
  const endpoints = lastGood && endpoints0.includes(lastGood) ? [lastGood, ...endpoints0.filter((u) => u !== lastGood)] : endpoints0;
  const body = 'data=' + encodeURIComponent(query);
  const failures = [];
  for (const url of endpoints) {
    for (let attempt = 1; attempt <= ATTEMPTS_PER_ENDPOINT; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        let json;
        try { json = JSON.parse(text); } catch { throw new Error('not JSON (mirror error page?)'); }
        if (!Array.isArray(json.elements)) throw new Error('no elements array');
        if (json.remark && /error|timed out|out of memory/i.test(json.remark)) throw new Error('remark: ' + json.remark);
        lastGood = url;
        return { elements: json.elements, source: url };
      } catch (err) {
        failures.push(url + ' attempt ' + attempt + ': ' + (err && err.message ? err.message : err));
        console.error('  ' + failures[failures.length - 1]);
        if (attempt < ATTEMPTS_PER_ENDPOINT) await sleep(RETRY_DELAY_MS);
      }
    }
  }
  throw new Error('All Overpass endpoints failed:\n' + failures.join('\n'));
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const out = resolve(opt('--out') || resolve(root, 'places-gr.json'));
  const overlayPath = resolve(opt('--overlay') || resolve(root, DEFAULT_OVERLAY));
  const endpoints = opt('--endpoint') ? [opt('--endpoint')] : ENDPOINTS;
  const warn = (m) => console.error('WARN ' + m);

  // Read (never write) the overlay first so a bad overlay fails before any network call.
  const overlay = readOverlay(overlayPath);
  const ootOverlay = readOutOfTownOverlay(resolve(opt('--oot-overlay') || resolve(root, DEFAULT_OOT_OVERLAY)));
  let feed;
  let note;
  if (args.includes('--merge-only')) {
    feed = JSON.parse(readFileSync(out, 'utf8'));
    if (!feed || feed.schemaVersion !== 1 || !Array.isArray(feed.places)) throw new Error('--merge-only: ' + out + ' is not a schemaVersion 1 feed');
    feed = withCoverage(feed); // the rings are code-defined; keep the envelope in step with them
    note = 'merge-only, no Overpass fetch';
  } else {
    const ringsOnly = args.includes('--rings-only');
    let elements = [];
    let basePlaces = [];
    let source;
    if (ringsOnly) {
      const prev = JSON.parse(readFileSync(out, 'utf8'));
      if (!prev || prev.schemaVersion !== 1 || !Array.isArray(prev.places)) throw new Error('--rings-only: ' + out + ' is not a schemaVersion 1 feed');
      basePlaces = prev.places;
    } else {
      console.error('Querying Overpass for bbox ' + BBOX.join(',') + ' ...');
      const gr = await queryOverpass(endpoints);
      elements = gr.elements;
      source = gr.source;
    }
    // One query per city (polite pacing between requests); a thin answer for any ring aborts before anything is written.
    for (const city of COVERAGE) {
      if (source !== undefined || city !== COVERAGE[0]) await sleep(PACE_MS);
      console.error('Querying Overpass for ' + city.name + ' (' + city.rings.length + ' ring' + (city.rings.length > 1 ? 's' : '') + ') ...');
      const res = await queryOverpass(endpoints, buildRingQuery(city.rings));
      source = res.source;
      const built = selectRingPlaces(res.elements, city);
      const n = (k) => built.filter((p) => p.kind === k).length;
      for (const [k, min] of Object.entries(MIN_CITY_COUNTS)) {
        if (n(k) < min) throw new Error('Refusing to write: ' + city.name + ' ' + k + ' count ' + n(k) + ' < ' + min + ' (bad Overpass answer?)');
      }
      basePlaces = basePlaces.concat(built);
    }
    feed = buildFeed(elements, source, new Date(), basePlaces);
    for (const [k, min] of Object.entries(MIN_COUNTS)) {
      if (feed.counts[k.toLowerCase()] < min) {
        throw new Error('Refusing to write: ' + k + ' count ' + feed.counts[k.toLowerCase()] + ' < ' + min + ' (bad Overpass answer?)');
      }
    }
    note = (ringsOnly ? 'rings-only, ' : '') + 'from ' + source;
  }
  const merged = mergeAllCurated(feed, overlay, ootOverlay, warn);
  console.error('Curated overlays: ' + merged.curatedTotal + '/' + (overlay.length + ootOverlay.length) + ' (' + merged.matched + ' on OSM places, ' + merged.added + ' added), ' + merged.missing.length + ' missing');
  const tmp = out + '.tmp';
  writeFileSync(tmp, serialize(merged.feed));
  renameSync(tmp, out);
  console.error('Duplicates dropped: ' + merged.duplicatesDropped.length + ', bbox ' + merged.feed.bbox.join(','));
  console.error('Per city: ' + JSON.stringify(cityCounts(merged.feed.places)));
  console.error('Wrote ' + out + ' (' + note + '): ' + JSON.stringify(merged.feed.counts));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(String(err && err.message ? err.message : err)); process.exit(1); });
}
