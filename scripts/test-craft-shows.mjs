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
