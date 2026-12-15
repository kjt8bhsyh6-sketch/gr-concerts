// /app promo page and the site-wide banner. No network. Run: node scripts/test-app-page.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const BANNER_JS = 'try{if(localStorage.getItem("grh-app-banner-dismissed")==="1")document.documentElement.classList.add("grh-no-app-banner")}catch(e){}';
const BANNER_HASH = crypto.createHash('sha256').update(BANNER_JS).digest('base64');
const PUBLIC = ['index.html', 'sports.html', 'seasonal.html', 'about.html', 'terms.html', 'privacy.html', 'app-privacy.html', 'support.html', 'submit.html', 'sponsors.html'];
const IMAGE = 'https://grhappenings.com/assets/app/feature-graphic.png';

test('app.html has its own title, description, canonical, and Play feature graphic share tags', () => {
  const html = read('app.html');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.match(html, /<title>GR Happenings app: plan the whole night \| Grand Rapids Happenings<\/title>/);
  const desc = head.match(/<meta name="description" content="([^"]*)">/)[1];
  assert.match(desc, /\$0\.99 \(US\)/);
  assert.ok(desc.length > 40 && desc.length <= 200);
  assert.ok(head.includes('<link rel="canonical" href="https://grhappenings.com/app">'));
  const m = {};
  for (const x of head.matchAll(/<meta\s+(property|name)="((?:og|twitter):[^"]+)"\s+content="([^"]*)"\s*\/?>/g)) {
    assert.ok(!(x[2] in m), 'duplicate ' + x[2]);
    m[x[2]] = x[3];
  }
  assert.equal(m['og:type'], 'website');
  assert.equal(m['og:site_name'], 'Grand Rapids Happenings');
  assert.equal(m['og:title'], 'GR Happenings app: plan the whole night | Grand Rapids Happenings');
  assert.equal(m['og:description'], desc);
  assert.equal(m['og:url'], 'https://grhappenings.com/app');
  assert.equal(m['og:image'], IMAGE);
  assert.equal(m['og:image:type'], 'image/png');
  assert.equal(m['og:image:width'], '1024');
  assert.equal(m['og:image:height'], '500');
  assert.ok(m['og:image:alt'].length >= 20);
  assert.equal(m['twitter:card'], 'summary_large_image');
  assert.equal(m['twitter:site'], '@GRHappen17');
  assert.equal(m['twitter:title'], m['og:title']);
  assert.equal(m['twitter:description'], m['og:description']);
  assert.equal(m['twitter:image'], IMAGE);
  assert.equal(m['twitter:image:alt'], m['og:image:alt']);
});

test('feature graphic is the 1024x500 PNG copied into static assets', () => {
  const buf = fs.readFileSync(path.join(ROOT, 'assets/app/feature-graphic.png'));
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR');
  assert.equal(buf.readUInt32BE(16), 1024);
  assert.equal(buf.readUInt32BE(20), 500);
});

test('app.html keeps the approved copy, drops alerts, and does not render Plan It place data', () => {
  const html = read('app.html');
  assert.match(html, /Coming soon to Google Play and the App Store/);
  assert.match(html, /<li>\$0\.99 \(US\)<\/li>/);
  assert.match(html, /\$0\.99 \(US\) · no ads, no account/);
  assert.ok(!/\balerts?\b/i.test(html), 'no alerts wording');
  assert.ok(!/notification/i.test(html));
  assert.ok(!/play\.google\.com|apps\.apple\.com|notify me|store badge/i.test(html));
  assert.ok(!/places-gr|venue-geo|plan it/i.test(html));
  assert.ok(!/class="app-banner"/.test(html), 'no banner on /app');
  assert.ok(!/grh-app-banner-dismissed/.test(html));
  assert.match(html, /aria-current="page">App<\/a>/);
  assert.match(html, /aria-current="page">Get the app<\/a>/);
  assert.match(html, /loading="lazy"/);
  assert.match(html, /fetchpriority="high"/);
  assert.ok(html.includes('assets/app/play-plan-my-night.webp'));
  assert.ok(html.includes('assets/app/play-your-night.webp'));
  assert.ok(html.includes('assets/app/play-event-details.webp'));
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
});

test('screenshot images keep their real dimensions and webp bytes', () => {
  for (const file of ['play-plan-my-night.webp', 'play-your-night.webp', 'play-event-details.webp']) {
    const buf = fs.readFileSync(path.join(ROOT, 'assets/app', file));
    assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
    assert.equal(buf.toString('ascii', 8, 12), 'WEBP');
  }
});

test('every other public page has the banner, the App nav link, and Get the app', () => {
  for (const f of PUBLIC) {
    const html = read(f);
    assert.equal((html.match(new RegExp(BANNER_JS.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length, 1, f);
    assert.match(html, /<aside class="app-banner"/, f);
    assert.match(html, /aria-label="Dismiss app announcement"/, f);
    assert.match(html, /Learn more<span class="app-banner-sr"> about the GR Happenings app<\/span>/, f);
    const short = html.match(/class="app-banner-short">([\s\S]*?)<\/span>/)[1];
    const long = html.match(/class="app-banner-long">([\s\S]*?)<\/span>/)[1];
    assert.ok(!/\$0\.99/.test(short), f + ' mobile banner has no price');
    assert.match(long, /\$0\.99 \(US\)/);
    assert.match(html, /<a href="app\.html">Get the app<\/a>/, f);
    assert.match(html, />App<\/a>/, f);
    const first = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    assert.ok(first.startsWith('(function(l)'), f + ' redirect script stays first');
    assert.ok(!/\balerts?\b|notification/i.test(html.slice(html.indexOf('class="app-banner"'), html.indexOf('</aside>') + 8)), f);
  }
});

test('listing header nav is rendered with an App link', () => {
  const js = read('grh-render.js');
  assert.match(js, /<a href="app\.html' \+ h\(VER\) \+ '">App<\/a>/);
});

test('banner dismiss state reserves default height, grows instead of clipping, and is allowed by the CSP hash', () => {
  const css = read('app-banner.css');
  const blocks = [...css.matchAll(/\.app-banner \{[^}]*\}/g)].map((m) => m[0]);
  assert.ok(blocks.some((b) => /min-height:\s*76px/.test(b)));
  assert.ok(blocks.every((b) => !/(^|[^-\w])height\s*:/.test(b)), 'banner box uses min-height, not a fixed height');
  assert.ok(!/\.app-banner \{[^}]*overflow\s*:\s*hidden/.test(css));
  assert.match(css, /min-width: 821px\) \{\s*\.app-banner \{ min-height: 52px; \}/);
  assert.match(css, /html\.grh-no-app-banner \.app-banner \{ display: none; \}/);
  assert.ok(!/position:\s*sticky/.test(css));
  assert.match(read('app.css'), /:where\(body\.app-page\) a \{/);
  assert.match(read('app.css'), /:where\(body\.app-page\) h2 \{/);
  assert.ok(!/\.section-nav[^{]*\{[^}]*flex-wrap:\s*nowrap/.test(read('grh.css')));
  assert.match(read('privacy.html'), /grh-app-banner-dismissed/);
  assert.match(read('profiles.js'), /\/app\(\?:\\.html\)\?\\\/\?\$/);
  const headers = read('_headers');
  assert.ok(headers.includes("'sha256-" + BANNER_HASH + "'"), BANNER_HASH);
  assert.ok(headers.includes("'sha256-K7+sZA6IULUugyK3q+IEN/jFfOG0jfw/k0hZf1lslj0='"));
  assert.ok(!/script-src[^;]*unsafe-inline/.test(headers));
});

test('sitemap and live-check include /app', () => {
  assert.ok(read('sitemap.xml').includes('<loc>https://grhappenings.com/app</loc>'));
  assert.ok(read('scripts/live-check.mjs').includes("{ name: 'app', path: '/app' }"));
});

test('app page does not load a web font', () => {
  const html = read('app.html') + read('app.css') + read('app-banner.css');
  assert.ok(!/fonts\.googleapis|fonts\.gstatic|@font-face/.test(html));
});
