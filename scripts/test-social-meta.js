// Social link previews: every public page carries complete Open Graph + Twitter/X card tags that point at a real 1200x630 PNG.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const IMAGE_URL = 'https://grhappenings.com/og-card.png';
const PAGES = [
  { file: 'index.html', url: 'https://grhappenings.com/' },
  { file: 'sports.html', url: 'https://grhappenings.com/sports' },
  { file: 'seasonal.html', url: 'https://grhappenings.com/seasonal' },
];
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&');

function metaMap(html) {
  const head = html.slice(0, html.indexOf('</head>'));
  const out = {};
  for (const m of head.matchAll(/<meta\s+(property|name)="([^"]+)"\s+content="([^"]*)"\s*\/?>/g)) {
    if (/^(og|twitter):/.test(m[2])) {
      assert.ok(!(m[2] in out), 'duplicate ' + m[2]);
      out[m[2]] = unescape(m[3]);
    }
  }
  return out;
}

for (const { file, url } of PAGES) {
  test(file + ' has the full Open Graph and Twitter/X card tag set', () => {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const m = metaMap(html);
    const desc = unescape(html.match(/<meta name="description" content="([^"]*)">/)[1]);
    assert.equal(m['og:type'], 'website');
    assert.equal(m['og:site_name'], 'Grand Rapids Happenings');
    assert.match(m['og:title'], /^Grand Rapids Happenings/);
    assert.ok(m['og:title'].length <= 60, 'og:title fits a preview line');
    assert.equal(m['og:description'], desc, 'og:description matches the page description');
    assert.ok(m['og:description'].length > 40 && m['og:description'].length <= 200);
    assert.equal(m['og:url'], url);
    assert.ok(html.includes('<link rel="canonical" href="' + url + '">'), 'og:url equals the canonical URL');
    assert.equal(m['og:image'], IMAGE_URL);
    assert.equal(m['og:image:type'], 'image/png');
    assert.equal(m['og:image:width'], '1200');
    assert.equal(m['og:image:height'], '630');
    assert.ok(m['og:image:alt'].length >= 20);
    assert.equal(m['twitter:card'], 'summary_large_image');
    assert.equal(m['twitter:site'], '@GRHappen17');
    assert.equal(m['twitter:title'], m['og:title']);
    assert.equal(m['twitter:description'], m['og:description']);
    assert.equal(m['twitter:image'], IMAGE_URL);
    assert.equal(m['twitter:image:alt'], m['og:image:alt']);
  });
}

test('page titles and descriptions differ so shared links are distinguishable', () => {
  const maps = PAGES.map((p) => metaMap(fs.readFileSync(path.join(ROOT, p.file), 'utf8')));
  for (const k of ['og:title', 'og:description', 'og:url']) assert.equal(new Set(maps.map((m) => m[k])).size, 3, k);
});

test('og-card.png is a real 1200x630 PNG under 600 KB, served from the site root', () => {
  const buf = fs.readFileSync(path.join(ROOT, 'og-card.png'));
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'PNG signature');
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR');
  assert.equal(buf.readUInt32BE(16), 1200, 'width');
  assert.equal(buf.readUInt32BE(20), 630, 'height');
  assert.ok(buf.length < 600 * 1024, 'size ' + buf.length);
});

test('the website HTML carries no Plan It / places feed references (apps only)', () => {
  for (const { file } of PAGES) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.ok(!/plan it|places-gr|venue-geo|nearby/i.test(html), file);
  }
});
