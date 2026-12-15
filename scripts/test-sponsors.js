// Founding sponsors page and the concerts-page strip. No network.
// Run: node scripts/test-sponsors.js
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const DESC = "Help keep Grand Rapids' free events calendar running. Founding sponsors get their name at the top of our events page, linked to their site.";
const PAGES = ['index.html', 'sports.html', 'seasonal.html', 'about.html', 'terms.html', 'privacy.html', 'app-privacy.html', 'support.html', 'submit.html', 'sponsors.html', 'app.html'];

test('sponsors.html matches the approved copy, links, and footer', () => {
  const html = read('sponsors.html');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.match(html, /<title>Become a Founding Sponsor \| Grand Rapids Happenings<\/title>/);
  assert.equal(head.match(/<meta name="description" content="([^"]*)">/)[1], DESC);
  assert.ok(head.includes('<link rel="canonical" href="https://grhappenings.com/sponsors">'));
  assert.match(html, /<h2 id="sp-h">Become a Founding Sponsor<\/h2>/);
  assert.ok(html.includes(DESC));
  assert.match(html, /<h3 id="tier-community">Community Sponsor<\/h3>/);
  assert.match(html, /<p class="sp-price">\$10<span>\/month<\/span><\/p>/);
  assert.match(html, /<h3 id="tier-featured">Featured Sponsor<\/h3>/);
  assert.match(html, /<p class="sp-price">\$25<span>\/month<\/span><\/p>/);
  assert.ok(html.includes('Listed first, with a larger name'));
  assert.match(html, /<a class="btn sp-btn" href="https:\/\/buy\.stripe\.com\/dRmdR1dFR6PG4wc9oz8N200" rel="noopener">Become a Community Sponsor: \$10\/mo<\/a>/);
  assert.match(html, /<a class="btn sp-btn" href="https:\/\/buy\.stripe\.com\/6oU00beJVfmc1k00S38N201" rel="noopener">Become a Featured Sponsor: \$25\/mo<\/a>/);
  assert.equal((html.match(/buy\.stripe\.com/g) || []).length, 2);
  assert.doesNotMatch(html, /buy\.stripe\.com[^>]*target=/);
  assert.match(html, /<strong>Cancel anytime\.<\/strong> <a class="sp-terms" href="terms\.html#sponsor-terms">Sponsor terms<\/a>/);
  assert.match(html, /<a href="mailto:grhappenings@gmail.com">grhappenings@gmail.com<\/a>/);
  assert.match(html, /<p class="subtitle">Founding Sponsors<\/p>/);
  assert.ok(html.includes('By The Canasta Club LLC. Always confirm details with the venue.'));
  assert.ok(html.includes('The Canasta Club LLC · PO Box 140186 · Grand Rapids, MI 49504'));
  assert.doesNotMatch(html, /MOCKUP|mk-note|Your Business Name|example\.com/i);
  assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic|@font-face|goatcounter|gc\.zgo\.at|track\.js/);
  assert.doesNotMatch(html, />Become a sponsor</);
});

test('sponsor buttons are at least 48px and the email link is at least 44px', () => {
  const css = read('style.css');
  assert.match(css, /a\.btn\.sp-btn\{[^}]*min-height:48px/);
  assert.match(css, /\.sp-contact a,\.sp-terms\{[^}]*min-height:44px/);
  assert.match(css, /a\.btn\.sp-btn\{[^}]*white-space:normal/);
});

test('sitemap and the after-merge check include /sponsors', () => {
  assert.ok(read('sitemap.xml').includes('<loc>https://grhappenings.com/sponsors</loc>'));
  assert.ok(read('scripts/live-check.mjs').includes("{ name: 'sponsors', path: '/sponsors' }"));
});

test('the sponsor list ships empty and documents the three fields', () => {
  const src = read('sponsors.js');
  assert.doesNotMatch(src, /example\.com|Your Business Name/i);
  const ctx = {};
  vm.runInNewContext(src, ctx);
  assert.equal(JSON.stringify(ctx.SPONSORS), '[]');
  assert.match(src, /name/);
  assert.match(src, /url/);
  assert.match(src, /tier/);
  assert.match(src, /featured/);
  assert.match(src, /community/);
  assert.ok(read('index.html').includes('src="sponsors.js?'));
});

test('the concerts footer links to /sponsors, and other footers do not', () => {
  const home = read('index.html');
  const foot = home.slice(home.lastIndexOf('<footer'));
  assert.match(foot, /<a href="sponsors\.html">Become a sponsor<\/a>/);
  assert.doesNotMatch(foot, /Support GR Happenings/);
  for (const f of PAGES) {
    if (f === 'index.html') continue;
    const html = read(f);
    const other = html.slice(html.lastIndexOf('<footer'));
    assert.doesNotMatch(other, /Become a sponsor/, f);
    assert.doesNotMatch(other, /Support GR Happenings/, f);
  }
});

test('the strip stylesheet keeps a 44px target and hides the desktop signup link on a phone', () => {
  const css = read('grh.css');
  assert.match(css, /\.sponsor-link \{[^}]*min-height: 44px/);
  assert.match(css, /\.sponsor-become \{[^}]*min-height: 44px/);
  assert.match(css, /\.sponsor-tile \{[^}]*min-height: 44px/);
  assert.match(css, /@media \(max-width: 600px\) \{\s*\.sponsor-become \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 600px\) \{\s*html\.grh-js:not\(\.grh-laid-out\) #listings:not\(\.noscript-box\) \{ display: none; \}/);
  assert.doesNotMatch(css, /html:not\(\.grh-laid-out\) #listings \{ display: none/);
  assert.match(css, /\.sponsor-heading \{[^}]*text-transform: none/);
  assert.doesNotMatch(css, /\.sponsor-heading \{[^}]*display:\s*none/);
  assert.doesNotMatch(css, /\.sponsor-disclosure \{[^}]*display:\s*none/);
});

test('terms and privacy use the memo text, including the Featured sentence', () => {
  const terms = read('terms.html');
  const privacy = read('privacy.html');
  const what = "Community Sponsor ($10 per month): your name and a link to your website at the top of our events pages, labeled as a paid sponsorship. Featured Sponsor ($25 per month): everything in Community, plus your name is listed first and shown larger. We may change the placement, layout, size or order of sponsor listings as the site changes, but Featured Sponsors will always be listed before, and shown larger than, Community Sponsors. We don't guarantee any number of views, clicks, visitors or sales. Sponsorship doesn't affect which events we list.";
  const stripe = 'Stripe\'s use of your information is covered by the Stripe Privacy Policy: <a href="https://stripe.com/privacy">https://stripe.com/privacy</a>.';
  assert.ok(terms.includes('id="sponsor-terms"'));
  assert.ok(terms.includes('<h2>Sponsor Terms</h2>'));
  assert.ok(terms.includes(what));
  assert.ok(terms.includes("Cancellation takes effect at the end of the month you've already paid for."));
  assert.ok(terms.includes('The Canasta Club LLC, P.O. Box 140186, Grand Rapids, MI 49504.'));
  assert.ok(terms.indexOf('id="sponsor-terms"') < terms.indexOf('Limitation of liability'));
  assert.ok(terms.includes('Featured Sponsor ($25 per month): everything in Community, plus your name is listed first and shown larger.'));
  assert.equal(terms.includes('Add only after Bill confirms'), false);
  assert.ok(terms.includes('Last updated Dec 15, 2026'));
  assert.ok(privacy.includes('<h2>Sponsors and payments (Stripe)</h2>'));
  assert.ok(privacy.includes(stripe));
  assert.ok(privacy.includes('Last updated December 15, 2026'));
  assert.ok(privacy.indexOf('<h2>Event submissions</h2>') < privacy.indexOf('<h2>Sponsors and payments (Stripe)</h2>'));
  assert.ok(privacy.indexOf('<h2>Sponsors and payments (Stripe)</h2>') < privacy.indexOf('<h2>Other sites</h2>'));
});

const GATE_JS = '(function(){var d=document.documentElement;d.classList.add("grh-js");function arm(){setTimeout(function(){if(!d.classList.contains("grh-laid-out"))d.classList.add("grh-laid-out")},1500)}if(document.getElementById("listings"))arm();else{var o=new MutationObserver(function(){if(document.getElementById("listings")){o.disconnect();arm()}});o.observe(d,{childList:true,subtree:true})}})();';

test('the phone hide needs the js gate and cannot match the noscript list', () => {
  const css = read('grh.css');
  assert.match(css, /html\.grh-js:not\(\.grh-laid-out\) #listings:not\(\.noscript-box\) \{ display: none; \}/);
  assert.doesNotMatch(css, /html:not\(\.grh-laid-out\)\s+#listings/);
  assert.doesNotMatch(css, /#listings\s*\{[^}]*display:\s*none/);
  for (const f of ['index.html', 'sports.html', 'seasonal.html']) {
    assert.match(read(f), /<noscript><section id="listings" class="noscript-box">/, f);
    assert.ok(read(f).includes('<script>' + GATE_JS + '</script>'), f);
  }
  assert.match(GATE_JS, /setTimeout\(function\(\)\{if\(!d\.classList\.contains\("grh-laid-out"\)\)d\.classList\.add\("grh-laid-out"\)\},1500\)/);
  const hash = crypto.createHash('sha256').update(GATE_JS).digest('base64');
  assert.ok(read('_headers').includes("'sha256-" + hash + "'"), hash);
  assert.ok(!/script-src[^;]*unsafe-inline/.test(read('_headers')));
});

test('a throw inside applyPhoneMode still reveals the list', () => {
  const src = read('grh-ui.js');
  const body = src.match(/function applyPhoneMode\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(body, 'applyPhoneMode exists');
  assert.match(body[1], /finally \{[\s\S]*classList\.add\('grh-laid-out'\)/);
  const fn = new Function('mqPhone', 'buildPhone', 'restoreAll', 'closeSheet', 'reinitTiles', 'syncProxyAndBadge', 'syncChipScroll', 'document', body[1]);
  const html = { classes: new Set(), add(c) { this.classes.add(c); }, contains(c) { return this.classes.has(c); } };
  assert.throws(() => fn(
    { matches: true },
    () => { throw new Error('layout failed'); },
    () => {},
    () => {},
    () => {},
    () => { throw new Error('should not sync after the throw'); },
    () => {},
    { documentElement: { classList: html } }
  ), /layout failed/);
  assert.equal(html.contains('grh-laid-out'), true);
});
