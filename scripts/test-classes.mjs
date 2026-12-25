// Unit tests for Classes & Creative Studios (/classes)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadClassesData() {
  const src = fs.readFileSync(path.join(ROOT, 'classes.js'), 'utf8');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src + '; this.CLASSES_GROUPS = CLASSES_GROUPS; this.CLASSES_STUDIOS = CLASSES_STUDIOS; this.CLASSES_MONITORED_SOURCES = CLASSES_MONITORED_SOURCES;', ctx);
  return {
    groups: ctx.CLASSES_GROUPS,
    studios: ctx.CLASSES_STUDIOS,
    monitored: ctx.CLASSES_MONITORED_SOURCES,
  };
}

test('classes.js defines 6 groups, 30 studios, and 5 monitored sources', () => {
  const { groups, studios, monitored } = loadClassesData();
  assert.equal(groups.length, 6);
  assert.equal(studios.length, 30);
  assert.equal(monitored.length, 5);

  const expectedCounts = {
    painting: 5,
    pottery: 11,
    woodworking: 2,
    'glass-jewelry': 4,
    'fiber-candles': 4,
    community: 4,
  };
  const actualCounts = {};
  for (const s of studios) actualCounts[s.group] = (actualCounts[s.group] || 0) + 1;
  assert.deepEqual(actualCounts, expectedCounts);
});

test('every studio has unique id, valid group, non-empty metadata, and valid https URL', () => {
  const { groups, studios } = loadClassesData();
  const groupIds = new Set(groups.map((g) => g.id));
  const ids = new Set();

  for (const s of studios) {
    assert.ok(s.id && typeof s.id === 'string', 'id');
    assert.ok(!ids.has(s.id), 'duplicate id: ' + s.id);
    ids.add(s.id);
    assert.ok(s.name && s.name.trim().length > 0, 'name for ' + s.id);
    assert.ok(groupIds.has(s.group), 'invalid group for ' + s.id + ': ' + s.group);
    assert.ok(s.area && s.area.trim().length > 0, 'area for ' + s.id);
    assert.ok(s.offerings && s.offerings.trim().length > 0, 'offerings for ' + s.id);
    assert.ok(/^https:\/\//.test(s.url), 'https URL for ' + s.id + ': ' + s.url);
    assert.doesNotThrow(() => new URL(s.url), 'parseable URL for ' + s.id);
  }

  const glassblowing = studios.find((s) => s.id === 'grand-rapids-glassblowing-studio');
  assert.ok(glassblowing, 'Grand Rapids Glassblowing Studio present');
  assert.match(glassblowing.note || '', /March 2027/i, 'seasonal closure note present');
});

test('classes.html has canonical, CSP-hashed redirect script, no web fonts, no Plan It refs', () => {
  const html = fs.readFileSync(path.join(ROOT, 'classes.html'), 'utf8');
  const headers = fs.readFileSync(path.join(ROOT, '_headers'), 'utf8');

  assert.ok(html.includes('<link rel="canonical" href="https://grhappenings.com/classes">'));
  assert.ok(html.includes('<body data-page="classes">'));
  assert.ok(html.includes('<script src="classes.js?v='));
  assert.ok(html.includes('<script src="classes-app.js?v='));
  assert.ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com|@font-face/i.test(html), 'no web fonts');
  assert.ok(!/places-gr\.json|Plan It/i.test(html), 'no Plan It references');

  const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(inlineScript, 'head redirect script present');
  const hash = 'sha256-' + crypto.createHash('sha256').update(inlineScript[1]).digest('base64');
  assert.ok(headers.includes(hash), 'head redirect script hash matches _headers: ' + hash);
});

test('Classes tab is placed right next to Craft Shows across site pages, sitemap, and live-check', () => {
  const htmlPages = [
    'index.html', 'sports.html', 'craft-shows.html', 'classes.html', 'seasonal.html',
    'about.html', 'app.html', 'privacy.html', 'sponsors.html', 'submit.html', 'support.html', 'terms.html',
  ];
  for (const file of htmlPages) {
    const s = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(s, /Craft Shows<\/a><a href="classes\.html[^"]*"[^>]*>Classes<\/a><a href="seasonal\.html/, file + ' nav order');
  }

  for (const jsFile of ['grh-render.js', 'craft-shows-app.js', 'classes-app.js']) {
    const s = fs.readFileSync(path.join(ROOT, jsFile), 'utf8');
    assert.ok(s.includes('Craft Shows · Classes · Seasonal'), jsFile + ' masthead kicker');
    assert.match(s, /craft-shows\.html[\s\S]{0,120}classes\.html[\s\S]{0,120}seasonal\.html/, jsFile + ' section-nav order');
  }

  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('https://grhappenings.com/classes'), 'sitemap includes /classes');

  const liveCheck = fs.readFileSync(path.join(ROOT, 'scripts/live-check.mjs'), 'utf8');
  assert.ok(liveCheck.includes("path: '/classes'"), 'live-check includes /classes');
});

test('classes-app.js includes Suggest-a-studio CTA and monitored sources', () => {
  const src = fs.readFileSync(path.join(ROOT, 'classes-app.js'), 'utf8');
  assert.ok(src.includes('Know a local studio? Suggest one'), 'Suggest-a-studio CTA text');
  assert.ok(src.includes('href="submit.html"'), 'Suggest-a-studio CTA links to submit.html');
  assert.ok(src.includes('More Seasonal &amp; Rotating Sources We Monitor'), 'Monitored sources heading');
});
