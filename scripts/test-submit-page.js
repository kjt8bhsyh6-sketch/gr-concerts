// Submit an event (production, Option A): /submit, its config, privacy text, and the footer links.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const IMAGE_URL = 'https://grhappenings.com/og-card.png';
const PROD_SITEKEY = '0x4AAAAAAGttQmsapxX2wnja';

function loadConfig() {
  return new Function(read('config.js') + ';return CONFIG;')();
}

test('config.js turns the form on with the production Worker URL and the real Turnstile sitekey', () => {
  const C = loadConfig();
  assert.equal(C.SHOW_SUBMIT_EVENT, true);
  assert.equal(C.SUBMIT_API_URL, 'https://grhappenings.com/api/submit-event');
  assert.equal(C.TURNSTILE_SITEKEY, PROD_SITEKEY);
  const src = read('config.js');
  assert.ok(!/staging|1x00000000000000000000AA|2x00000000000000000000AB/.test(src), 'no staging URL or test sitekey');
  assert.ok(!/secret/i.test(src.replace(/the secret lives only in the Worker/, '')), 'no secret in config.js');
});

test('submit.html is production-ready: indexable, canonical, full OG + Twitter/X tags', () => {
  const html = read('submit.html');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(!/noindex/i.test(html));
  assert.ok(head.includes('<link rel="canonical" href="https://grhappenings.com/submit">'));
  const m = {};
  for (const x of head.matchAll(/<meta\s+(property|name)="((?:og|twitter):[^"]+)"\s+content="([^"]*)"\s*\/?>/g)) {
    assert.ok(!(x[2] in m), 'duplicate ' + x[2]);
    m[x[2]] = x[3];
  }
  const desc = head.match(/<meta name="description" content="([^"]*)">/)[1];
  assert.equal(m['og:type'], 'website');
  assert.equal(m['og:site_name'], 'Grand Rapids Happenings');
  assert.match(m['og:title'], /^Grand Rapids Happenings/);
  assert.equal(m['og:description'], desc);
  assert.equal(m['og:url'], 'https://grhappenings.com/submit');
  assert.equal(m['og:image'], IMAGE_URL);
  assert.equal(m['og:image:width'], '1200');
  assert.equal(m['og:image:height'], '630');
  assert.equal(m['twitter:card'], 'summary_large_image');
  assert.equal(m['twitter:site'], '@GRHappen17');
  assert.equal(m['twitter:title'], m['og:title']);
  assert.equal(m['twitter:image'], IMAGE_URL);
});

test('submit.html has no staging host, test sitekey, web fonts, or Plan It / places references', () => {
  const html = read('submit.html') + read('submit.js');
  assert.ok(!/staging|1x00000000000000000000AA/.test(html));
  assert.ok(!/fonts\.googleapis|fonts\.gstatic|@font-face/.test(html));
  assert.ok(!/plan it|plan-night|places-gr|venue-geo|nearby/i.test(html));
  assert.ok(read('submit.html').includes('<script src="config.js?v='));
});

test('the same inline redirect script as privacy.html, so the CSP hash still matches', () => {
  const s = (f) => read(f).match(/<script>(\(function\(l\)[\s\S]*?)<\/script>/)[1];
  assert.equal(s('submit.html'), s('privacy.html'));
  assert.equal(s('submit.html'), s('index.html'));
});

test('CSP allows Turnstile (script + frame)', () => {
  const h = read('_headers');
  assert.match(h, /script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.match(h, /frame-src [^;]*https:\/\/challenges\.cloudflare\.com/);
});

test('Concerts, Sports and Seasonal footers link to /submit; nav.time-tabs stays gone', () => {
  for (const f of ['index.html', 'sports.html', 'seasonal.html']) {
    const html = read(f);
    assert.match(html, /<nav class="foot-nav" aria-label="Footer">[^]*?<a href="submit\.html">Submit an event<\/a>/, f);
    assert.ok(!/time-tabs/.test(html), f);
    assert.ok(!/plan it|places-gr|nearby/i.test(html), f);
  }
});

test('privacy.html has the final event-submissions text, the salted-hash line, and the Dec 15 date', () => {
  const html = read('privacy.html');
  assert.ok(html.includes('Last updated December 15, 2026'));
  assert.ok(!html.includes('Google Forms'));
  const turn = html.indexOf('Turnstile privacy addendum</a>.</p>');
  const salt = html.indexOf('the counter is deleted within 2 hours.');
  const queue = html.indexOf('Submissions go into a private review queue');
  assert.ok(turn > 0 && salt > turn && queue > salt);
  assert.ok(html.indexOf('<h2>Event submissions</h2>') < html.indexOf('<h2>Other sites</h2>'));
});

test('sitemap lists /submit', () => {
  assert.ok(read('sitemap.xml').includes('<loc>https://grhappenings.com/submit</loc>'));
});

test('submit.html retention note repeats the approved privacy sentence verbatim', () => {
  const sentence = 'After we publish or decline a submission, we delete your name, email, and any other contact details within 30 days.';
  assert.ok(read('submit.html').includes(sentence));
  assert.ok(read('privacy.html').includes(sentence));
  assert.ok(!/until the submission is published or rejected/.test(read('submit.html')));
});

test('submit.html is usable without JS and has no misused ARIA', () => {
  const html = read('submit.html');
  assert.match(html, /<noscript>[^]*grhappenings@gmail\.com[^]*<\/noscript>/);
  assert.match(html, /<form id="submit-form"[^>]*\shidden>/, 'form stays hidden until the script runs');
  assert.ok(!/method="post"|action="submit\.html"/.test(html));
  assert.ok(!/aria-expanded/.test(html + read('submit.js')));
  assert.ok(!/slot\.(set|remove)Attribute\("aria-invalid"/.test(read('submit.js')));
  const alerts = [...html.matchAll(/role="alert"/g)].length;
  assert.ok(alerts <= 2, 'only the summary and the spam-check error are live regions, got ' + alerts);
});

test('submit.js manages focus, keeps the button focusable, resets the spam check on every failure, and sets date min/max', () => {
  const js = read('submit.js');
  assert.ok(!/button\.disabled\s*=/.test(js), 'use aria-disabled, not disabled');
  assert.ok(js.includes('aria-disabled'));
  assert.ok(/firstBad\.focus\(\)/.test(js) && /summary\.focus\(\)/.test(js));
  assert.ok((js.match(/resetSpamCheck\(\)/g) || []).length >= 3, 'reset in both failure paths');
  assert.ok(/dateInput\.min\s*=/.test(js) && /dateInput\.max\s*=/.test(js));
  assert.ok(read('submit.html').includes('id="form-summary" class="alert alert-error" role="alert" tabindex="-1"'));
});

test('every public page footer links to /submit', () => {
  for (const f of ['index.html', 'sports.html', 'seasonal.html', 'privacy.html', 'about.html', 'terms.html', 'support.html', 'app-privacy.html', 'sponsors.html']) {
    assert.match(read(f), /<nav class="foot(?:links|-nav)"[^>]*>[^]*?<a href="submit\.html">Submit an event<\/a>/, f);
  }
});

test('live-check covers /submit and the /api/submit-event preflight and GET', () => {
  const src = read('scripts/live-check.mjs');
  assert.ok(src.includes("{ name: 'submit', path: '/submit' }"));
  assert.ok(src.includes('/api/submit-event') && src.includes("'OPTIONS'") && src.includes('405'));
});

test('one dominant cache stamp on submit.html matches index.html (live-check stamp logic)', () => {
  const mode = (h) => {
    const c = {};
    for (const m of h.matchAll(/\?v=(\d{8,14})/g)) c[m[1]] = (c[m[1]] || 0) + 1;
    return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
  };
  assert.equal(mode(read('submit.html')), mode(read('index.html')));
});

test('operator runbook documents review, purge and the 30-day backstop', () => {
  const d = read('docs/SUBMIT-QUEUE.md');
  assert.ok(d.includes('2592000') && d.includes('kv key list') && d.includes('kv key delete') && d.includes('c706e333d4114d3da27e37b8a0714cbe'));
});
