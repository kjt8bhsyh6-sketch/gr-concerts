import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { isInGrhArea, isCraftShowTitle, classifyArea, hashEventList } from './collect-craft-shows.mjs';
import { GENRES } from '../worker/src/submit-event.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('craft-shows.js holds valid verified entries with no placeholder/example text', () => {
  const ctx = {};
  vm.runInNewContext(read('craft-shows.js') + '; this.CRAFT_SHOWS = CRAFT_SHOWS;', ctx);
  assert.ok(Array.isArray(ctx.CRAFT_SHOWS));
  for (const s of ctx.CRAFT_SHOWS) {
    assert.ok(s.id && s.name && /^\d{4}-\d{2}-\d{2}$/.test(s.date), 'valid id, name, date');
    assert.ok(/^https:\/\//.test(s.link), 'https primary link: ' + s.link);
    assert.ok(!/\bexample\b|placeholder|tbd/i.test(s.name + ' ' + s.summary), 'no placeholder copy');
  }
});

test('collector filters GRH NEAR towns and excludes craft classes/kids programs', () => {
  assert.equal(isInGrhArea('Hudsonville Fairgrounds, Hudsonville, MI'), true);
  assert.equal(isInGrhArea('Grandville High School, Grandville'), true);
  assert.equal(isInGrhArea('Traverse City Civic Center'), false);
  assert.equal(isCraftShowTitle('NV Band Boosters Spring Craft Show'), true);
  assert.equal(isCraftShowTitle('Farmgirl Flea Spring Market'), true);
  assert.equal(isCraftShowTitle('Kids Craft Workshop at Library'), false);
  assert.equal(isCraftShowTitle('Paint & Sip Craft Class'), false);
  assert.equal(classifyArea('Grandville, MI'), 'Grandville & Wyoming');
  assert.equal(classifyArea('Hudsonville, MI'), 'Nearby Kent County');
  assert.equal(classifyArea('Holland, MI'), 'Holland & Lakeshore');
  assert.equal(classifyArea('Grand Rapids, MI'), 'Grand Rapids');
});

test('collector hashEventList is order-independent and deterministic', () => {
  const a = { title: 'Show A', date: '2027-05-21', venue: 'Hudsonville', url: 'https://example.com/a' };
  const b = { title: 'Show B', date: '2027-09-24', venue: 'Grandville', url: 'https://example.com/b' };
  assert.equal(hashEventList([a, b]), hashEventList([b, a]));
  assert.notEqual(hashEventList([a]), hashEventList([a, b]));
});

test('Craft Shows tab sits between Sports and Seasonal across pages and sitemap', () => {
  assert.match(read('grh-render.js'), /sports\.html[^]*craft-shows\.html[^]*seasonal\.html/);
  for (const f of ['index.html', 'sports.html', 'craft-shows.html', 'seasonal.html', 'app.html', 'submit.html', 'about.html', 'privacy.html', 'terms.html']) {
    assert.match(read(f), /sports\.html[^]*craft-shows\.html[^]*seasonal\.html/, f + ' has Craft Shows between Sports and Seasonal');
  }
  assert.ok(read('sitemap.xml').includes('<loc>https://grhappenings.com/craft-shows</loc>'));
});

test('Submit form and Worker GENRES allow Craft Show / Vendor Fair', () => {
  assert.ok(read('submit.html').includes('<option value="Craft Show / Vendor Fair">Craft Show / Vendor Fair</option>'));
  assert.ok(GENRES.includes('Craft Show / Vendor Fair'));
});

import { spawnSync } from 'node:child_process';
import os from 'node:os';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'grh-craft-test-'));

test('node --check passes for live-check.mjs and collect-craft-shows.mjs', () => {
  for (const f of ['scripts/live-check.mjs', 'scripts/collect-craft-shows.mjs']) {
    const r = spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { encoding: 'utf8' });
    assert.equal(r.status, 0, f + ' syntax: ' + r.stderr);
  }
  const live = read('scripts/live-check.mjs');
  assert.ok(live.includes("{ name: 'craft-shows', path: '/craft-shows' }"), 'live-check covers /craft-shows');
  assert.ok(live.trimEnd().split('\n').length > 900, 'live-check.mjs is not truncated');
});

test('every Craft Shows submit link keeps ?category=craft-show', () => {
  const app = read('craft-shows-app.js');
  const links = [...app.matchAll(/href="(submit\.html[^"]*)"/g)].map(m => m[1]);
  assert.ok(links.length >= 5, 'expected the Craft Shows submit links, got ' + links.length);
  for (const l of links) assert.equal(l, 'submit.html?category=craft-show', 'submit link: ' + l);
  const ctas = [...app.matchAll(/href="([^"]*)"[^>]*>\+ Submit a craft show/g)].map(m => m[1]);
  assert.ok(ctas.length >= 2, 'gold Submit a craft show CTAs present');
  for (const l of ctas) assert.equal(l, 'submit.html?category=craft-show');
  assert.match(read('craft-shows.html'), /href="submit\.html\?category=craft-show">submit a craft show/);
});

function realIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

test('craft-shows.js dates are real ISO dates matching the 7 verified 2027 craft shows', () => {
  const ctx = {};
  vm.runInNewContext(read('craft-shows.js') + '; this.CRAFT_SHOWS = CRAFT_SHOWS;', ctx);
  const expected = {
    'farmgirl-flea-spring-market-2027': { date: '2027-05-21', end: '2027-05-22', link: 'https://www.farmgirlflea.com/spring-market' },
    'farmgirl-flea-fall-market-2027': { date: '2027-09-24', end: '2027-09-25', link: 'https://www.farmgirlflea.com/fall-market' },
    'sandy-pines-craft-vendor-show-memorial-2027': { date: '2027-05-29', end: '2027-05-29', link: 'https://sandypines.com/event/craft-vendor-show/2027-05-29/', town: 'Hopkins' },
    'sandy-pines-craft-vendor-show-fourth-of-july-2027': { date: '2027-07-03', end: '2027-07-03', link: 'https://sandypines.com/event/craft-vendor-show/2027-05-29/', town: 'Hopkins' },
    'sandy-pines-craft-vendor-show-christmas-2027': { date: '2027-08-07', end: '2027-08-07', link: 'https://sandypines.com/event/craft-vendor-show/2027-05-29/', town: 'Hopkins' },
    'sandy-pines-craft-vendor-show-labor-day-2027': { date: '2027-09-04', end: '2027-09-04', link: 'https://sandypines.com/event/craft-vendor-show/2027-05-29/', town: 'Hopkins' },
    'east-grand-rapids-fine-art-fair-2027': { date: '2027-06-18', end: '2027-06-20', link: 'https://www.theguild.org/fair/egr-fine-art-fair/', town: 'East Grand Rapids' },
  };
  assert.equal(ctx.CRAFT_SHOWS.length, Object.keys(expected).length);
  for (const s of ctx.CRAFT_SHOWS) {
    assert.ok(realIsoDate(s.date), 'real start date: ' + s.date);
    assert.ok(realIsoDate(s.end), 'real end date: ' + s.end);
    assert.ok(s.end >= s.date, 'end on or after start');
    assert.ok(s.added ? realIsoDate(s.added) : true, 'real added date');
    const e = expected[s.id];
    assert.ok(e, 'known verified id: ' + s.id);
    assert.equal(s.date, e.date, s.id + ' start date');
    assert.equal(s.end, e.end, s.id + ' end date');
    assert.equal(s.link, e.link, s.id + ' primary link');
    if (e.town) assert.equal(s.town, e.town, s.id + ' town');
    assert.ok(s.dates.includes(String(Number(s.date.slice(8)))), s.id + ' display dates include start day');
  }
});

test('every craft show uses one of the 4 Area pills, ids are unique, and data is in date order', () => {
  const ctx = {};
  vm.runInNewContext(read('craft-shows.js') + '; this.CRAFT_SHOWS = CRAFT_SHOWS;', ctx);
  const pills = ['Grand Rapids', 'Grandville & Wyoming', 'Nearby Kent County', 'Holland & Lakeshore'];
  const ids = new Set();
  let prev = '';
  for (const s of ctx.CRAFT_SHOWS) {
    assert.ok(pills.includes(s.area), s.id + ' area is an Area pill: ' + s.area);
    assert.ok(!ids.has(s.id), 'unique id: ' + s.id);
    ids.add(s.id);
    assert.ok(s.date >= prev, s.id + ' is in date order');
    prev = s.date;
  }
});

test('collector hash changes when only a show date changes', () => {
  const a = { title: 'Show A', date: '2027-05-21', venue: 'Hudsonville', url: 'https://example.com/a' };
  assert.notEqual(hashEventList([a]), hashEventList([{ ...a, date: '2027-05-22' }]));
});

test('collector exits non-zero on a corrupt state file and leaves it unchanged', () => {
  const dir = tmp();
  const state = path.join(dir, 'state.json');
  const corrupt = '{ "version": 1, "sources": { "allevents-gr": ';
  fs.writeFileSync(state, corrupt);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/collect-craft-shows.mjs'), '--dry-run', '--state', state], { encoding: 'utf8', timeout: 30000 });
  assert.notEqual(r.status, 0, 'corrupt state exits non-zero');
  assert.match(r.stderr, /not valid JSON/);
  assert.equal(fs.readFileSync(state, 'utf8'), corrupt, 'corrupt state file not overwritten');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('collector exits non-zero when every source fails', () => {
  const dir = tmp();
  const preload = path.join(dir, 'fail-fetch.mjs');
  fs.writeFileSync(preload, "globalThis.fetch = async () => { throw new Error('forced offline for test'); };\n");
  const state = path.join(dir, 'missing-state.json');
  const r = spawnSync(process.execPath, ['--import', preload, path.join(ROOT, 'scripts/collect-craft-shows.mjs'), '--dry-run', '--state', state], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 1, 'all sources failed exits 1; stderr: ' + r.stderr);
  const summary = JSON.parse(r.stdout);
  assert.equal(summary.allSourcesFailed, true);
  assert.equal(summary.succeededSources, 0);
  assert.equal(fs.existsSync(state), false, 'dry run writes no state');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- Indie venue watchlist (7 venue-owned sources, Bill-approved 2026-12-24) ----
import { SOURCES, parseSourceResult, filterItems, isIndieMarketTitle, resolveYearlessRange, parseSquarespaceJson } from './collect-craft-shows.mjs';

const INDIE = {
  'indie-city-built': 'https://www.citybuiltbrewing.com/events?format=json',
  'indie-downtown-market': 'https://www.downtownmarketgr.com/public-events?format=json',
  'indie-fulton-street-market': 'https://www.fultonstreetmarket.org/events?format=json',
  'indie-studio-park': 'https://www.studioparkgr.com/holiday-market',
  'indie-made-market': 'https://mademkt.com/markets/grand-rapids/',
  'indie-gram': 'https://www.artmuseumgr.org/events/merchants-makers-at-gram',
  'indie-lowell-arts': 'https://www.lowellarts.org/gallery-exhibits/artist-market',
};
const src = (id) => SOURCES.find(s => s.id === id);
const ms = (iso) => Date.parse(iso);

const SQ_FIXTURE = JSON.stringify({
  upcoming: [
    { title: 'Spring Makers Market', startDate: ms('2027-04-10T15:00:00Z'), endDate: ms('2027-04-10T20:00:00Z'), fullUrl: '/events/spring-makers-market' },
    { title: 'Food Truck Monday with The Urban Dog', startDate: ms('2027-04-12T20:00:00Z'), endDate: ms('2027-04-12T23:00:00Z'), fullUrl: '/events/food-truck' },
    { title: 'Holiday Market Vendor Workshop', startDate: ms('2027-04-13T20:00:00Z'), endDate: ms('2027-04-13T22:00:00Z'), fullUrl: '/events/workshop' },
    { title: 'Plug \'N\' Play Open Mic Night', startDate: ms('2027-04-14T23:00:00Z'), endDate: ms('2027-04-15T01:00:00Z'), fullUrl: '/events/open-mic' },
  ],
  past: [
    { title: 'Christkindl Markt 2026', startDate: ms('2026-12-20T17:00:00Z'), endDate: ms('2026-12-24T21:00:00Z'), fullUrl: '/public-events/christkindl-markt-2026-12-20' },
    { title: 'Yoga on the Plaza!', startDate: ms('2026-12-16T14:00:00Z'), endDate: ms('2026-12-16T15:00:00Z'), fullUrl: '/events/yoga' },
    { title: 'Winter Holiday Market', startDate: ms('2026-12-13T16:00:00Z'), endDate: ms('2026-12-13T21:00:00Z'), fullUrl: '/events/winter-holiday-market' },
  ],
});

const STUDIO_PARK_FIXTURE = `<html><body><div class="h4">November 18 \u2013 December 23</div><div class="h2">The Holiday Market</div>
<div class="h3">Presented by Arts Marketplace</div><p>Glowing chalets stocked with handmade, giftable stuff.</p>
<p>© 2026 Studio C</p></body></html>`;
const MADE_MARKET_FIXTURE = `<html><head><title>Grand Rapids Holiday 2026 - Made Market</title></head><body>
<h5 class="wp-block-heading">November 21, 2026</h5><h3 class="wp-block-heading">Grand Rapids <br>Holiday Market</h3>
<p>Goei Center<br>818 Butterworth St SW</p><p>Louisville - Dec. 5</p></body></html>`;
const gramFixture = (name, start, desc) => `<html><head><script type="application/ld+json">${JSON.stringify({ '@graph': [
  { '@type': 'Event', name, startDate: start, endDate: start, url: 'https://www.artmuseumgr.org/events/merchants-makers-at-gram', description: desc, location: { '@type': 'Place', name: 'GRAM Terrace', address: { addressLocality: 'Grand Rapids', streetAddress: '101 Monroe Center St NW' } } },
  { '@type': 'Event', name: 'Drop-in Studio', startDate: '2027-01-05', url: 'https://www.artmuseumgr.org/events/drop-in-studio' },
] })}</script></head><body></body></html>`;
const LOWELL_FIXTURE = `<html><head><title>Artist Market | Lowell Arts</title></head><body><h2>Artist Market</h2><h3>Market Dates</h3>
<p>November 5, 2026 &ndash; January 16, 2027</p><p>Artist Market Reception Thursday, Nov 12</p></body></html>`;

test('watchlist has the 10 original sources plus the 7 approved indie venues, with unique ids', () => {
  assert.equal(SOURCES.length, 17);
  const ids = SOURCES.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length, 'unique source ids');
  for (const [id, url] of Object.entries(INDIE)) {
    const s = src(id);
    assert.ok(s, 'source present: ' + id);
    assert.equal(s.url, url, id + ' URL');
    assert.equal(s.indie, true, id + ' marked indie');
  }
  assert.equal(SOURCES.filter(s => s.indie).length, 7);
  assert.ok(!ids.some(id => /littlefoot/i.test(id)), 'Littlefoot (aggregator-only evidence) is not on the watchlist');
});

test('indie market title filter keeps craft/maker markets and drops classes, concerts, food, and resale events', () => {
  for (const t of ['Bad Idea Social Club Holiday Art Market', 'ART! at the Market', 'Winter Holiday Market', 'Christkindl Markt 2026', 'Ceramics, Cement & Pottery Pop-up', 'BIPOC Night Market', 'Black Friday Market']) {
    assert.equal(isIndieMarketTitle(t), true, 'keep: ' + t);
  }
  for (const t of ['Food Truck Monday with The Urban Dog', 'Plug \'N\' Play Open Mic Nights!', 'Yoga on the Plaza!', 'R\u00c1K-Stars Karaoke Night', 'Summer Rummage Sale', 'Holiday Market Vendor Workshop', 'Culinary Conversations: Best Practices', 'Fulton Street Farmers Market', 'Live Music: Holiday Market Afterparty']) {
    assert.equal(isIndieMarketTitle(t), false, 'drop: ' + t);
  }
});

test('Squarespace JSON parser reads upcoming markets and keeps a running multi-day market listed under past', () => {
  const s = src('indie-downtown-market');
  const r = parseSquarespaceJson(SQ_FIXTURE, s);
  const titles = r.items.map(i => i.title).sort();
  assert.deepEqual(titles, ['Christkindl Markt 2026', 'Spring Makers Market']);
  const spring = r.items.find(i => i.title === 'Spring Makers Market');
  assert.equal(spring.date, '2027-04-10');
  assert.equal(spring.url, 'https://www.downtownmarketgr.com/events/spring-makers-market');
  assert.equal(spring.city, 'Grand Rapids');
  const ck = r.items.find(i => i.title === 'Christkindl Markt 2026');
  assert.equal(ck.listedAsPast, true);
  assert.equal(ck.date, '2026-12-20');
  assert.equal(ck.endDate, '2026-12-24');
  assert.equal(r.watchDates.length, 7);
  const kept = filterItems(r.items, '2026-12-24', new Set(r.watchDates)).map(i => i.title).sort();
  assert.deepEqual(kept, ['Christkindl Markt 2026', 'Spring Makers Market']);
  // After it ends, the running market drops out.
  assert.deepEqual(filterItems(r.items, '2026-12-25', new Set(r.watchDates)).map(i => i.title), ['Spring Makers Market']);
  // Once the page stops listing that start date, the stored lead is not kept alive.
  assert.deepEqual(filterItems(r.items, '2026-12-22', new Set(['2027-04-10'])).map(i => i.title), ['Spring Makers Market']);
  assert.throws(() => parseSquarespaceJson('<html>not json</html>', s));
  assert.throws(() => parseSquarespaceJson('{"website":{}}', s), /no upcoming\/past/);
});

test('Studio Park parser reads the yearless holiday market range using the page copyright year', () => {
  const s = src('indie-studio-park');
  const r = parseSourceResult(s, STUDIO_PARK_FIXTURE, {});
  assert.equal(r.structural, true);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].date, '2026-11-18');
  assert.equal(r.items[0].endDate, '2026-12-23');
  assert.equal(filterItems(r.items, '2026-12-24').length, 0, 'ended Dec 23, not upcoming on Dec 24');
  // Same page checked in the next season keeps its own year only if the page changes; anchor is the page, not today.
  assert.deepEqual(resolveYearlessRange({ sm: '11', sd: '18', em: '12', ed: '23' }, '2027-12-31'), { date: '2027-11-18', endDate: '2027-12-23' });
  const gone = parseSourceResult(s, '<html><body>Page not found</body></html>', {});
  assert.equal(gone.structural, false, 'redesigned/missing page is a structural failure');
});

test('Made Market parser reads the Grand Rapids date and venue and ignores other cities', () => {
  const s = src('indie-made-market');
  const r = parseSourceResult(s, MADE_MARKET_FIXTURE, {});
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].title, 'Made Market Grand Rapids Holiday Market');
  assert.equal(r.items[0].date, '2026-11-21');
  assert.match(r.items[0].venue, /Goei Center/);
  const other = parseSourceResult(s, MADE_MARKET_FIXTURE.replace('Grand Rapids Holiday 2026 - Made Market', 'Louisville Holiday 2026 - Made Market'), {});
  assert.equal(other.items.length, 0);
});

test('GRAM parser reads only the JSON-LD event on the Merchants + Makers URL', () => {
  const s = src('indie-gram');
  const r = parseSourceResult(s, gramFixture('Create & Collaborate at GRAM', '2026-09-26T12:00:00-04:00', 'Artist and Maker Market showcasing original work from local vendors'), {});
  assert.equal(r.structural, true);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].title, 'Create & Collaborate at GRAM');
  assert.equal(r.items[0].date, '2026-09-26');
  assert.equal(r.items[0].venueMarketPage, true);
  const next = parseSourceResult(s, gramFixture('Create & Collaborate at GRAM', '2027-09-25T12:00:00-04:00', 'Artist and Maker Market'), {});
  assert.deepEqual(filterItems(next.items, '2026-12-24').map(i => i.date), ['2027-09-25'], 'renamed event on the maker-market URL is still watched');
  assert.equal(parseSourceResult(s, '<html><body>no structured data</body></html>', {}).structural, false);
});

test('Lowell Arts parser reads Market Dates across the year boundary (&ndash; entity)', () => {
  const s = src('indie-lowell-arts');
  const r = parseSourceResult(s, LOWELL_FIXTURE, {});
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].date, '2026-11-05');
  assert.equal(r.items[0].endDate, '2027-01-16');
  const kept = filterItems(r.items, '2026-12-24');
  assert.equal(kept.length, 1);
  assert.equal(kept[0].area, 'Nearby Kent County');
  assert.equal(filterItems(r.items, '2027-01-17').length, 0);
});

test('indie venue hash ignores raw page noise and changes when a market date changes', () => {
  const s = src('indie-lowell-arts');
  const a = parseSourceResult(s, LOWELL_FIXTURE, {}).items;
  const noisy = parseSourceResult(s, LOWELL_FIXTURE.replace('<body>', '<body><script>var csrf="' + Math.random() + '";</script><p>Visits: ' + Date.now() + '</p>'), {}).items;
  assert.equal(hashEventList(filterItems(a, '2026-12-24')), hashEventList(filterItems(noisy, '2026-12-24')));
  const moved = parseSourceResult(s, LOWELL_FIXTURE.replace('January 16, 2027', 'January 17, 2027'), {}).items;
  assert.equal(moved[0].endDate, '2027-01-17');
  const sq = src('indie-city-built');
  const base = parseSquarespaceJson(SQ_FIXTURE, sq).items;
  const shifted = parseSquarespaceJson(SQ_FIXTURE.replace(String(ms('2027-04-10T15:00:00Z')), String(ms('2027-04-11T15:00:00Z'))), sq).items;
  assert.notEqual(hashEventList(base), hashEventList(shifted), 'Squarespace market date change alters the hash');
});

const SQ_PRELOAD = "globalThis.fetch = async (url) => { const u = String(url); for (const [k, v] of Object.entries(bodies)) if (u.includes(k)) return new Response(v, { status: 200 }); if (/format=json/.test(u)) return new Response(JSON.stringify({ upcoming: [], past: [] }), { status: 200 }); return new Response('<html></html>', { status: 200 }); };\n";

test('an indie venue page that loses its expected format is reported failed and its stored state is kept', () => {
  const dir = tmp();
  const state = path.join(dir, 'state.json');
  const seeded = { version: 1, sources: { 'indie-lowell-arts': { url: INDIE['indie-lowell-arts'], hash: 'abc', etag: null, lastModified: null, totalParsed: 1, items: [] } } };
  fs.writeFileSync(state, JSON.stringify(seeded));
  const preload = path.join(dir, 'fake-fetch.mjs');
  const bodies = {
    'studioparkgr.com': STUDIO_PARK_FIXTURE,
    'mademkt.com': MADE_MARKET_FIXTURE,
    'artmuseumgr.org': gramFixture('Create & Collaborate at GRAM', '2026-09-26T12:00:00-04:00', 'Artist and Maker Market'),
    'lowellarts.org': '<html><body>Redesigned</body></html>',
  };
  fs.writeFileSync(preload, 'const bodies = ' + JSON.stringify(bodies) + ';\n' + SQ_PRELOAD);
  const r = spawnSync(process.execPath, ['--import', preload, path.join(ROOT, 'scripts/collect-craft-shows.mjs'), '--state', state], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, 'partial failure still exits 0: ' + r.stderr);
  const summary = JSON.parse(r.stdout);
  const lowell = summary.sources.find(s => s.id === 'indie-lowell-arts');
  assert.equal(summary.sourcesChecked, 17);
  assert.equal(lowell.changed, false);
  assert.match(lowell.error, /not recognized/);
  assert.equal(summary.failedSources, 1);
  const after = JSON.parse(fs.readFileSync(state, 'utf8'));
  assert.equal(after.sources['indie-lowell-arts'].hash, 'abc', 'stored hash kept on structural failure');
  fs.rmSync(dir, { recursive: true, force: true });
});
