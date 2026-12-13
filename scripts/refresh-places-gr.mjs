#!/usr/bin/env node
// Refresh places-gr.json: a cached, public Grand Rapids metro places feed (dinner, drinks, parking)
// built from live OpenStreetMap data via the Overpass API. Zero dependencies (Node 18+).
//
//   node scripts/refresh-places-gr.mjs [--out places-gr.json] [--endpoint https://.../api/interpreter]
//
// Place data (c) OpenStreetMap contributors, ODbL 1.0 - https://www.openstreetmap.org/copyright
// Run weekly (see docs/places-gr.md). Never invents data: every field is copied from an OSM tag.
import { writeFileSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USER_AGENT = 'GRHappenings/1.0 (+https://grhappenings.com)';
const ENDPOINTS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
// [south, west, north, east] - Greater Grand Rapids metro (downtown, Bridge St, Wealthy St, Eastown,
// Studio Park, Meijer Gardens, Van Andel Arena, 20 Monroe, The Intersection, DeVos, ...).
export const BBOX = [42.85, -85.82, 43.08, -85.48];
const ATTRIBUTION = 'Place data \u00a9 OpenStreetMap contributors (ODbL)';
const ATTRIBUTION_URL = 'https://www.openstreetmap.org/copyright';
const REQUEST_TIMEOUT_MS = 120000;
const ATTEMPTS_PER_ENDPOINT = 2;
const RETRY_DELAY_MS = 4000;
// Refuse to overwrite a good file with a thin or broken answer.
const MIN_COUNTS = { DINNER: 200, DRINKS: 40, PARKING: 100 };

const DINNER_AMENITIES = new Set(['restaurant', 'cafe', 'fast_food', 'food_court']);
const DRINKS_AMENITIES = new Set(['bar', 'pub', 'biergarten', 'nightclub']);
const DRINKS_CRAFTS = new Set(['brewery', 'winery', 'distillery', 'cidery']);
// Parking we cannot actually use as a visitor.
const BLOCKED_ACCESS = new Set(['private', 'no', 'customers', 'employees', 'permit', 'residents', 'delivery']);

export function buildQuery(bbox = BBOX) {
  const b = bbox.join(',');
  return '[out:json][timeout:180];(' +
    'nwr["amenity"~"^(restaurant|cafe|fast_food|food_court|bar|pub|biergarten|nightclub|parking)$"]["name"](' + b + ');' +
    'nwr["amenity"="parking"](' + b + ');' +
    'nwr["craft"~"^(brewery|winery|distillery|cidery)$"]["name"](' + b + ');' +
    ');out center tags;';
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
export function toPlace(el) {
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
    if (!clean(tags.name) && !clean(tags.operator) && !['multi-storey', 'underground'].includes(ptype)) return null;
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

export function buildFeed(elements, source, now = new Date()) {
  const byId = new Map();
  for (const el of elements) {
    const p = toPlace(el);
    if (p && !byId.has(p.id)) byId.set(p.id, p);
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const places = [...byId.values()].sort((a, b) =>
    cmp(a.kind, b.kind) || cmp(a.name.toLowerCase(), b.name.toLowerCase()) || cmp(a.id, b.id));
  const counts = { total: places.length, dinner: 0, drinks: 0, parking: 0 };
  for (const p of places) counts[p.kind.toLowerCase()]++;
  return {
    schemaVersion: 1,
    generatedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    attribution: ATTRIBUTION,
    attributionUrl: ATTRIBUTION_URL,
    source,
    bbox: BBOX,
    counts,
    places,
  };
}

// Compact, one place per line: small file, readable diffs.
export function serialize(feed) {
  const { places, ...head } = feed;
  const headJson = JSON.stringify(head).slice(0, -1);
  return headJson + ',"places":[\n' + places.map((p) => JSON.stringify(p)).join(',\n') + '\n]}\n';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function queryOverpass(endpoints) {
  const body = 'data=' + encodeURIComponent(buildQuery());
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
        const json = await res.json();
        if (!Array.isArray(json.elements)) throw new Error('no elements array');
        if (json.remark && /error|timed out|out of memory/i.test(json.remark)) throw new Error('remark: ' + json.remark);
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
  const endpoints = opt('--endpoint') ? [opt('--endpoint')] : ENDPOINTS;

  console.error('Querying Overpass for bbox ' + BBOX.join(',') + ' ...');
  const { elements, source } = await queryOverpass(endpoints);
  const feed = buildFeed(elements, source);
  for (const [k, min] of Object.entries(MIN_COUNTS)) {
    if (feed.counts[k.toLowerCase()] < min) {
      throw new Error('Refusing to write: ' + k + ' count ' + feed.counts[k.toLowerCase()] + ' < ' + min + ' (bad Overpass answer?)');
    }
  }
  const tmp = out + '.tmp';
  writeFileSync(tmp, serialize(feed));
  renameSync(tmp, out);
  console.error('Wrote ' + out + ' from ' + source + ': ' + JSON.stringify(feed.counts));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(String(err && err.message ? err.message : err)); process.exit(1); });
}
