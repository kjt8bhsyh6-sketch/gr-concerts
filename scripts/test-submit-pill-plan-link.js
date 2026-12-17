// Header "+ Submit an event" pill and the details-only "Plan your whole night in the app" link
// (Bill-approved mockup v1 + details-only option, 2026-12-17).
// Run: node --test scripts/test-submit-pill-plan-link.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { ROOT } = require('./grh-page-env.js');

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGES = ['index.html', 'sports.html', 'seasonal.html'];

test('masthead has the desktop, phone and 320px Submit pills linking to submit.html; footer link stays', () => {
  const r = read('grh-render.js');
  assert.match(r, /<a class="hdr-submit" href="submit\.html">\+ Submit an event<\/a>' \+\s*'<button type="button" class="nav-account"/);
  assert.match(r, /<a class="hdr-submit hdr-submit-top" href="submit\.html" aria-label="\+ Submit an event"><span aria-hidden="true">\+ Submit<\/span><\/a>/);
  assert.match(r, /<div class="hdr-submit-row"><a class="hdr-submit" href="submit\.html">\+ Submit an event<\/a><\/div>/);
  for (const f of PAGES) assert.match(read(f), /href="submit\.html">Submit an event/, f + ' footer link');
});

test('app link lives only in the split pane / phone sheet actions, never in the card action row', () => {
  const s = read('grh-split.js');
  assert.equal((s.match(/class="plan-app-link"/g) || []).length, 1);
  assert.match(s, /acts \+= '<a class="plan-app-link" href="\/app"/);
  assert.doesNotMatch(read('grh-render.js'), /plan-app-link/);
  assert.doesNotMatch(read('grh-ui.js'), /plan-app-link/);
  assert.doesNotMatch(read('grh.css'), /\.qa-row > \.plan-app-link/);
  assert.match(read('grh.css'), /\.plan-app-link \{[\s\S]*?min-height: 44px;/);
  assert.match(read('grh.css'), /\.hdr-submit \{[\s\S]*?min-height: 44px;/);
});

const CHROME = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find((c) => spawnSync('which', [c]).status === 0);
const SKIP = !CHROME || typeof WebSocket === 'undefined' ? 'needs headless Chrome and a global WebSocket' : false;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      if (p === '/app') p = '/app.html';
      if (p === '/submit') p = '/submit.html';
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function openBrowser() {
  const port = 9800 + Math.floor(Math.random() * 150);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'grh-pill-test-'));
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 80; i++) {
    try { targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); if (targets.length) break; } catch (e) { /* not up yet */ }
    await sleep(250);
  }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const pend = {};
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; } };
  const send = (method, params) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) throw new Error('page error: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result.result.value;
  };
  const close = () => { try { ws.close(); } catch (e) { /* ignore */ } chrome.kill(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* ignore */ } };
  return { send, ev, close };
}

async function page(b, base, file, width, height, mobile) {
  await b.send('Page.enable');
  await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: !!mobile });
  await b.send('Page.navigate', { url: base + '/' + file });
  for (let i = 0; i < 40; i++) { await sleep(250); if (await b.ev("!!document.querySelector('.show-item')")) break; }
  await sleep(500);
}

// Visible Submit pills: [text, accessible name, href path, height, width]
const VIS_PILLS = "Array.prototype.filter.call(document.querySelectorAll('.hdr-submit'), function (a) { return a.getClientRects().length > 0; }).map(function (a) { var r = a.getBoundingClientRect(); return [a.textContent.trim(), a.getAttribute('aria-label') || a.textContent.trim(), new URL(a.href).pathname, Math.round(r.height), Math.round(r.width)]; })";
const LINK_INFO = "(function (a) { if (!a) return null; var r = a.getBoundingClientRect(); return [a.getAttribute('href'), a.textContent.replace(/\\s+/g, ' ').trim(), Math.round(r.height), !!a.querySelector('svg')]; })";

test('browser: Submit pill placement and size; details-only app link; none on phone cards', { skip: SKIP, timeout: 180000 }, async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await openBrowser();
  try {
    for (const file of PAGES) {
      // Desktop 1280
      await page(b, base, file, 1280, 800, false);
      let pills = await b.ev(VIS_PILLS);
      assert.equal(pills.length, 1, file + ' desktop: one visible Submit pill');
      assert.equal(pills[0][0], '+ Submit an event', file + ' desktop pill text');
      assert.match(pills[0][2], /^\/submit(\.html)?$/, file + ' desktop pill href');
      assert.ok(pills[0][3] >= 44 && pills[0][4] >= 44, file + ' desktop pill >= 44px');
      // Computed style: the desktop nav pill must be the gold-outlined pill from mockup v1, not a plain nav link
      // (regression guard for Sam QA P2 on PR #49: .section-nav a rules outranked .hdr-submit).
      const cs = await b.ev("(function(){var a=document.querySelector('.section-nav a.hdr-submit');var c=getComputedStyle(a);var r=a.getBoundingClientRect();return {bt:c.borderTopWidth,bb:c.borderBottomWidth,bc:c.borderTopColor,bbc:c.borderBottomColor,bs:c.borderTopStyle,bls:c.borderLeftStyle,bl:c.borderLeftWidth,br:c.borderLeftColor,radius:c.borderTopLeftRadius,bg:c.backgroundColor,color:c.color,pl:c.paddingLeft,pr:c.paddingRight,h:Math.round(r.height)};})()");
      assert.equal(cs.bs, 'solid', file + ' desktop pill border style');
      // Chrome rounds used border widths down to whole device pixels, so 1.5px reads as 1px at DPR 1; require a visible border on every side.
      for (const side of ['bt', 'bb', 'bl']) assert.ok(parseFloat(cs[side]) >= 1 && parseFloat(cs[side]) <= 1.5, file + ' desktop pill border ' + side + ' visible, got ' + cs[side]);
      assert.equal(cs.bls, 'solid', file + ' desktop pill side border style');
      assert.equal(cs.bbc, 'rgb(242, 169, 59)', file + ' desktop pill gold bottom border');
      assert.equal(cs.bc, 'rgb(242, 169, 59)', file + ' desktop pill gold border');
      assert.equal(cs.br, 'rgb(242, 169, 59)', file + ' desktop pill gold side border');
      assert.ok(parseFloat(cs.radius) >= 22, file + ' desktop pill fully rounded, got ' + cs.radius);
      assert.equal(cs.bg, 'rgba(242, 169, 59, 0.12)', file + ' desktop pill gold-tinted background');
      assert.equal(cs.color, 'rgb(247, 200, 115)', file + ' desktop pill gold text');
      assert.equal(cs.pl, '14px', file + ' desktop pill left padding');
      assert.equal(cs.pr, '14px', file + ' desktop pill right padding');
      assert.equal(cs.h, 44, file + ' desktop pill 44px tall');
      assert.equal(await b.ev("document.documentElement.scrollWidth <= innerWidth"), true, file + ' desktop no overflow');
      let pane = await b.ev(LINK_INFO + "(document.querySelector('.sp-pane .sp-actions > .plan-app-link'))");
      assert.ok(pane, file + ' desktop pane has the app link');
      assert.equal(pane[0], '/app');
      assert.equal(pane[1].replace(/\s+/g, ''), 'Planyourwholenightintheapp\u2192');
      assert.ok(pane[2] >= 44 && pane[3], file + ' pane link >= 44px with phone icon');

      // Phones
      for (const w of [390, 375, 360, 320]) {
        await page(b, base, file, w, 844, true);
        pills = await b.ev(VIS_PILLS);
        assert.equal(pills.length, 1, file + ' ' + w + ': one visible Submit pill');
        assert.equal(pills[0][1], '+ Submit an event', file + ' ' + w + ' accessible name');
        assert.equal(pills[0][0], w < 360 ? '+ Submit an event' : '+ Submit', file + ' ' + w + ' visible text');
        assert.match(pills[0][2], /^\/submit(\.html)?$/);
        assert.ok(pills[0][3] >= 44 && pills[0][4] >= 44, file + ' ' + w + ' pill >= 44px');
        assert.equal(await b.ev("document.documentElement.scrollWidth <= innerWidth"), true, file + ' ' + w + ' no horizontal overflow');
        const navRows = await b.ev("(function(){var t={};document.querySelectorAll('.section-nav > a, .section-nav > button').forEach(function(e){if(e.getClientRects().length)t[Math.round(e.getBoundingClientRect().top)]=1});return Object.keys(t).length})()");
        assert.equal(navRows, 1, file + ' ' + w + ' nav row does not wrap');
        assert.equal(await b.ev("document.querySelectorAll('#listings .plan-app-link').length"), 0, file + ' ' + w + ' no app link on phone cards');
        await b.ev("document.querySelector('#listings .week-panel:not([hidden]) .show-item .show-sub').scrollIntoView({block:'center'}); document.querySelector('#listings .week-panel:not([hidden]) .show-item .show-sub').click(); 1");
        await sleep(600);
        const sheet = await b.ev(LINK_INFO + "(document.querySelector('#dsheet .sp-actions-sheet > .plan-app-link'))");
        assert.ok(sheet, file + ' ' + w + ' details sheet has the app link');
        assert.equal(sheet[0], '/app');
        assert.ok(sheet[2] >= 44, file + ' ' + w + ' sheet link >= 44px');
        assert.equal(await b.ev("document.querySelectorAll('#listings .plan-app-link').length"), 0, file + ' ' + w + ' still none on cards');
        await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await sleep(400);
      }
    }
  } finally { b.close(); srv.close(); }
});
