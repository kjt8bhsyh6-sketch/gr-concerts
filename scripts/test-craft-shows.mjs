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
