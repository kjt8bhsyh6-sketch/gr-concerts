// Unit tests for the direct event link format (Share button + Facebook posts): ?event=<id> on the clean page URL.
// Run: node --test scripts/test-grh-deeplink.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadPage, concert, ROOT } = require('./grh-page-env.js');

const PAGES = [
  ['concerts', 'https://grhappenings.com/'],
  ['sports', 'https://grhappenings.com/sports'],
  ['seasonal', 'https://grhappenings.com/seasonal']
];

for (const [page, canon] of PAGES) {
  test('eventUrl on ' + page + ' is the clean page URL + ?event=<id>, with no utm or hash', () => {
    const { data } = loadPage({ page, concerts: [concert({})] });
    assert.equal(typeof data.eventUrl, 'function');
    assert.equal(data.eventUrl('show-2026-12-10-test-band'), canon + '?event=show-2026-12-10-test-band');
    const u = new URL(data.eventUrl('game-2026-12-19-grand-rapids-griffins-vs-x'));
    assert.equal(u.searchParams.get('event'), 'game-2026-12-19-grand-rapids-griffins-vs-x');
    assert.equal(u.hash, '');
    assert.equal(Array.from(u.searchParams.keys()).join(','), 'event');
  });
}

test('eventUrl percent-encodes odd characters so the id survives Facebook round trips', () => {
  const { data } = loadPage({ page: 'concerts', concerts: [concert({})] });
  const url = data.eventUrl('show-a&b c#d');
  assert.equal(new URL(url).searchParams.get('event'), 'show-a&b c#d');
  assert.ok(!/[ #]/.test(url.replace(/^https:\/\/grhappenings\.com\/\?event=/, '')));
});

test('Share uses eventUrl, deep links are handled after all scripts load, and no Plan It / places-gr fetch came back', () => {
  const ui = fs.readFileSync(path.join(ROOT, 'grh-ui.js'), 'utf8');
  const split = fs.readFileSync(path.join(ROOT, 'grh-split.js'), 'utf8');
  assert.match(ui, /D\.eventUrl\(sid\)/);
  assert.match(ui, /DOMContentLoaded/);
  assert.match(ui, /get\('event'\)/);
  assert.match(split, /GRHSplit\.reveal/);
  for (const f of ['grh-ui.js', 'grh-split.js', 'grh-render.js']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/places-gr/.test(s.replace(/\/\/.*$/gm, '')), f + ' does not fetch places-gr.json');
  }
});
