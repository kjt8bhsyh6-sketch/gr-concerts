// Browser behaviour checks for the v1.3 pages (chip arrows, action row choosers, Just Announced, phone sheet).
// Runs the real pages in headless Chrome over a throwaway local static server. Skips itself when Chrome or
// WebSocket are not available (the logic and markup tests in the sibling files always run).
// Run: node --test scripts/test-grh-browser.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { ROOT } = require('./grh-page-env.js');

const CHROME = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find((c) => spawnSync('which', [c]).status === 0);
const SKIP = !CHROME || typeof WebSocket === 'undefined' ? 'needs headless Chrome and a global WebSocket' : false;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function openBrowser() {
  const port = 9400 + Math.floor(Math.random() * 400);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'grh-browser-test-'));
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
  const key = async (k, code) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: code || k, windowsVirtualKeyCode: { Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Home: 36, End: 35, Tab: 9 }[k] || 0 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: code || k, windowsVirtualKeyCode: { Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Home: 36, End: 35, Tab: 9 }[k] || 0 });
  };
  const close = () => { try { ws.close(); } catch (e) { /* ignore */ } chrome.kill(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* ignore */ } };
  return { send, ev, key, close };
}

async function page(b, base, file, width, height, mobile) {
  await b.send('Page.enable');
  await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: !!mobile });
  await b.send('Page.navigate', { url: base + '/' + file });
  for (let i = 0; i < 40; i++) { await sleep(250); if (await b.ev("!!document.querySelector('.show-item')")) break; }
  await sleep(400);
}

test('browser: desktop chip arrows, action row choosers, Just Announced', { skip: SKIP, timeout: 120000 }, async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await openBrowser();
  try {
    await page(b, base, 'index.html?layout=list', 1280, 900, false);

    // chip arrows: prev disabled at the start, next scrolls, both end states handled, focus never lost
    assert.equal(await b.ev("document.querySelector('.cs-prev').disabled"), true);
    assert.equal(await b.ev("document.querySelector('.cs-next').disabled"), false);
    await b.ev("document.querySelector('.cs-next').focus(); document.querySelector('.cs-next').click(); 1");
    await sleep(900);
    assert.ok(await b.ev("document.querySelector('.chip-strip').scrollLeft") > 100, 'strip scrolled');
    assert.equal(await b.ev("document.querySelector('.cs-prev').disabled"), false);
    for (let i = 0; i < 40 && !(await b.ev("document.querySelector('.cs-next').disabled")); i++) { await b.ev("document.querySelector('.cs-next').click(); 1"); await sleep(250); }
    assert.equal(await b.ev("document.querySelector('.cs-next').disabled"), true, 'next disabled at the end');
    assert.notEqual(await b.ev('document.activeElement.tagName'), 'BODY', 'focus not lost when next became disabled');
    assert.equal(await b.ev("document.querySelector('.cs-hint').offsetParent === null"), true, 'hint hidden on desktop');
    // arrows meet the 44px target
    assert.ok(await b.ev("(()=>{const r=document.querySelector('.cs-prev').getBoundingClientRect();return r.width>=44&&r.height>=44})()"));

    // no More menu anywhere, action row present on the first row
    assert.equal(await b.ev("document.querySelectorAll('.more-menu, .more-popover').length"), 0);
    assert.equal(await b.ev("document.querySelector('.show-item .qa-row').querySelectorAll('.qa').length"), 6);

    // Calendar chooser: open, one-at-a-time, Escape returns focus to the trigger
    const cal = "document.querySelector('.show-item .qa-trigger[data-qa-trigger=cal]')";
    const map = "document.querySelector('.show-item .qa-trigger[data-qa-trigger=map]')";
    await b.ev(cal + '.focus(); ' + cal + '.click(); 1');
    assert.equal(await b.ev(cal + ".getAttribute('aria-expanded')"), 'true');
    assert.equal(await b.ev("(()=>{const p=document.getElementById(" + cal + ".getAttribute('aria-controls'));return !p.hidden && p.querySelectorAll('.qa-choice').length})()"), 2);
    await b.ev(map + '.focus(); ' + map + '.click(); 1');
    assert.equal(await b.ev(cal + ".getAttribute('aria-expanded')"), 'false', 'only one chooser open');
    assert.equal(await b.ev(map + ".getAttribute('aria-expanded')"), 'true');
    await b.key('Escape');
    assert.equal(await b.ev(map + ".getAttribute('aria-expanded')"), 'false', 'Escape closes');
    assert.equal(await b.ev('document.activeElement === ' + map), true, 'Escape returns focus to the trigger');
    // ArrowDown on the trigger opens it and focuses the first choice; Escape from inside returns focus
    await b.key('ArrowDown');
    assert.equal(await b.ev(map + ".getAttribute('aria-expanded')"), 'true');
    assert.equal(await b.ev("document.activeElement.classList.contains('qa-choice')"), true);
    await b.key('ArrowDown');
    assert.equal(await b.ev("document.activeElement.textContent.trim()"), 'Apple Maps');
    await b.key('Escape');
    assert.equal(await b.ev('document.activeElement === ' + map), true);
    // outside click closes without stealing focus
    await b.ev(cal + '.click(); 1');
    await b.ev("document.querySelector('h1, .masthead').click(); 1");
    assert.equal(await b.ev(cal + ".getAttribute('aria-expanded')"), 'false', 'outside click closes');
    // choosing an option closes the chooser and returns focus to the trigger
    await b.ev(map + '.click(); 1');
    await b.ev("document.querySelector('.show-item .qa-pop:not([hidden]) a.qa-choice').addEventListener('click', e => e.preventDefault(), { once: true }); document.querySelector('.show-item .qa-pop:not([hidden]) a.qa-choice').click(); 1");
    assert.equal(await b.ev(map + ".getAttribute('aria-expanded')"), 'false');
    assert.equal(await b.ev('document.activeElement === ' + map), true, 'choice returns focus to the trigger');

    // Going keeps its icon and, when pressed, changes its visible label and icon (not colour alone) and toggles aria-pressed
    await b.ev("document.querySelector('.show-item .qa[data-pick=going]').click(); 1");
    assert.equal(await b.ev("document.querySelector('.show-item .qa[data-pick=going]').getAttribute('aria-pressed')"), 'true');
    assert.equal(await b.ev("(()=>{const x=document.querySelector('.show-item .qa[data-pick=going]');return !!x.querySelector('svg')&&x.querySelector('.qa-label').textContent})()"), 'Going \u2713');
    await b.ev("document.querySelector('.show-item .qa[data-pick=going]').click(); 1"); // leave no saved pick behind in this throwaway profile

    // Details & bio opens the liner and keeps aria-expanded in sync with the title button
    await b.ev("document.querySelector('.show-item .qa-details').click(); 1");
    assert.equal(await b.ev("document.querySelector('.show-item .qa-details').getAttribute('aria-expanded')"), 'true');
    assert.equal(await b.ev("document.querySelector('.show-item .show-title-btn').getAttribute('aria-expanded')"), 'true');

    // every visible action control is 44px tall
    assert.equal(await b.ev("[...document.querySelectorAll('.show-item .qa')].filter(e=>e.offsetParent).filter(e=>e.getBoundingClientRect().height<43.5).length"), 0);

    // Just Announced: real summary, aria-expanded follows open state, gold pill differs from Tickets
    assert.equal(await b.ev("document.querySelector('.just-box > summary').getAttribute('aria-expanded')"), 'false');
    await b.ev("document.querySelector('.just-box > summary').click(); 1");
    assert.equal(await b.ev("document.querySelector('.just-box > summary').getAttribute('aria-expanded')"), 'true');
    await b.ev("document.querySelector('.just-box > summary').click(); 1");
    const look = await b.ev("(()=>{const s=getComputedStyle(document.querySelector('.just-box > summary')),t=getComputedStyle(document.querySelector('.btn-primary'));return JSON.stringify({sr:s.borderRadius,sb:s.borderTopWidth+' '+s.borderTopColor,tr:t.borderRadius,tb:t.borderTopWidth,h:document.querySelector('.just-box > summary').getBoundingClientRect().height})})()");
    const lk = JSON.parse(look);
    assert.notEqual(lk.sb.split(' ')[0], lk.tb, 'Just Announced has a border Tickets does not');
    assert.ok(lk.h >= 44);
  } finally { b.close(); srv.close(); }
});

test('browser: phone Filters sheet shows genres as one scrolling line with the hint; Just Announced chip', { skip: SKIP, timeout: 120000 }, async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await openBrowser();
  try {
    await page(b, base, 'index.html', 390, 844, true);
    await b.ev("document.getElementById('m-filters-btn').click(); 1");
    await sleep(500);
    assert.equal(await b.ev("getComputedStyle(document.querySelector('.cs-prev')).display"), 'none', 'no arrows on phone');
    assert.equal(await b.ev("document.querySelector('.cs-hint').offsetParent !== null"), true, 'hint visible');
    assert.match(await b.ev("document.querySelector('.cs-hint').textContent.trim()"), /^Swipe sideways for more genres/);
    const oneLine = await b.ev("(()=>{const c=[...document.querySelectorAll('.chip-strip .gchip')];return c[0].offsetTop===c[c.length-1].offsetTop})()");
    assert.equal(oneLine, true, 'genre chips are one line');
    assert.equal(await b.ev("(()=>{const s=document.querySelector('.chip-strip');return s.scrollWidth>s.clientWidth})()"), true, 'the line scrolls sideways');
    assert.equal(await b.ev("document.documentElement.scrollWidth<=innerWidth"), true, 'no sideways page scroll');
    await b.ev("document.querySelector('.sheet-close').click(); 1");
    await sleep(300);
    const chip = JSON.parse(await b.ev("(()=>{const c=document.querySelector('.pchip-just');const r=c.getBoundingClientRect();return JSON.stringify({exp:c.getAttribute('aria-expanded'),h:r.height,svg:!!c.querySelector('svg'),emoji:/🆕/.test(c.textContent),text:c.textContent.trim()})})()"));
    assert.equal(chip.exp, 'false');
    assert.ok(chip.h >= 44);
    assert.equal(chip.svg, true);
    assert.equal(chip.emoji, false);
    assert.match(chip.text, /^Just Announced\s*\d+$/);
  } finally { b.close(); srv.close(); }
});

test('browser: pressed Going/Interested show a check mark and filled icon; action row is one Tab stop with arrow keys inside', { skip: SKIP, timeout: 120000 }, async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await openBrowser();
  const pick = (kind) => "(()=>{const x=document.querySelector('.show-item .qa[data-pick=" + kind + "]');const u=x.querySelector('use');return JSON.stringify({label:x.querySelector('.qa-label').textContent,icon:u&&u.getAttribute('href'),pressed:x.getAttribute('aria-pressed'),aria:x.getAttribute('aria-label')})})()";
  try {
    await page(b, base, 'index.html?layout=list', 1280, 1000, false);
    for (const [kind, word, icon] of [['going', 'Going', 'star'], ['interested', 'Interested', 'heart']]) {
      let s = JSON.parse(await b.ev(pick(kind)));
      assert.equal(s.label, word);
      assert.equal(s.icon, '#grh-qa-' + icon);
      await b.ev("document.querySelector('.show-item .qa[data-pick=" + kind + "]').click(); 1");
      s = JSON.parse(await b.ev(pick(kind)));
      assert.equal(s.pressed, 'true');
      assert.equal(s.label, word + ' \u2713', 'pressed label adds a check mark');
      assert.equal(s.icon, '#grh-qa-' + icon + '-fill', 'pressed icon is filled');
      assert.ok(s.aria.startsWith(word + ' \u2713'), 'aria-label starts with the visible text');
      await b.ev("document.querySelector('.show-item .qa[data-pick=" + kind + "]').click(); 1");
      s = JSON.parse(await b.ev(pick(kind)));
      assert.equal(s.pressed, 'false');
      assert.equal(s.label, word);
      assert.equal(s.icon, '#grh-qa-' + icon);
    }

    // Roving tabindex: one tab stop for the action row, Left/Right/Home/End move inside it
    const tabIdx = "(()=>{const r=document.querySelector('.show-item .qa-row');return [...r.querySelectorAll('button.qa')].map(x=>x.tabIndex).join(',')})()";
    assert.equal(await b.ev(tabIdx), '0,-1,-1,-1,-1,-1');
    const focused = "(()=>{const a=document.activeElement;const r=document.querySelector('.show-item .qa-row');return [...r.querySelectorAll('button.qa')].indexOf(a)})()";
    await b.ev("document.querySelector('.show-item .qa-details').focus(); 1");
    await b.key('ArrowRight');
    assert.equal(await b.ev(focused), 1);
    await b.key('End');
    assert.equal(await b.ev(focused), 5);
    await b.key('ArrowRight');
    assert.equal(await b.ev(focused), 0, 'wraps');
    await b.key('Tab');
    const next = await b.ev("(()=>{const a=document.activeElement;return a.closest('.show-item')===document.querySelector('.show-item')})()");
    assert.equal(next, false, 'Tab leaves the listing instead of moving to the next action');
  } finally { b.close(); srv.close(); }
});

test('browser: phone Details & bio opens a bottom sheet, closes three ways, and never moves the page', { skip: SKIP, timeout: 120000 }, async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await openBrowser();
  try {
    await page(b, base, 'index.html', 390, 844, true);
    await b.ev("(()=>{const d=[...document.querySelectorAll('.show-item .qa-details')].filter((x)=>x.getClientRects().length)[1]; window.__d=d; d.scrollIntoView({block:'center'}); return 1})()");
    await sleep(500);
    const y0 = await b.ev('Math.round(scrollY)');
    for (const how of ['backdrop', 'x', 'esc']) {
      await b.ev('window.__d.click(); 1');
      await sleep(450);
      const st = JSON.parse(await b.ev("(()=>{const s=document.getElementById('dsheet');const p=s.querySelector('.dsheet-panel');const x=s.querySelector('.dsheet-x').getBoundingClientRect();return JSON.stringify({hidden:s.hidden,role:p.getAttribute('role'),modal:p.getAttribute('aria-modal'),title:!!s.querySelector('.sp-title').textContent,xw:x.width,xh:x.height,exp:window.__d.getAttribute('aria-expanded'),inline:document.getElementById(window.__d.getAttribute('aria-controls')).classList.contains('is-open'),y:Math.round(scrollY),tickets:!!s.querySelector('.sp-actions .sp-tickets'),going:!!s.querySelector('.sp-actions [data-pick=going]')})})()"));
      assert.equal(st.hidden, false, how + ': sheet is open');
      assert.equal(st.role, 'dialog');
      assert.equal(st.modal, 'true');
      assert.equal(st.title, true);
      assert.ok(st.xw >= 44 && st.xh >= 44, 'close button is a 44 px target');
      assert.equal(st.exp, 'true');
      assert.equal(st.inline, false, 'the list does not open the inline panel on a phone');
      assert.equal(st.tickets && st.going, true, 'primary actions are in the sheet');
      assert.equal(st.y, y0, 'page did not move while open');
      if (how === 'backdrop') await b.ev("document.querySelector('.dsheet-backdrop').click(); 1");
      else if (how === 'x') await b.ev("document.querySelector('.dsheet-x').click(); 1");
      else await b.key('Escape');
      await sleep(450);
      const after = JSON.parse(await b.ev("JSON.stringify({hidden:document.getElementById('dsheet').hidden,y:Math.round(scrollY),focus:document.activeElement===window.__d,exp:window.__d.getAttribute('aria-expanded'),inert:document.querySelectorAll('[inert]').length})"));
      assert.equal(after.hidden, true, how + ': sheet closed');
      assert.equal(after.y, y0, how + ': scroll position kept');
      assert.equal(after.focus, true, how + ': focus back on the Details pill');
      assert.equal(after.exp, 'false');
      assert.equal(after.inert, 0, 'background is no longer inert');
    }
    assert.equal(await b.ev('document.documentElement.scrollWidth<=innerWidth'), true, 'no sideways page scroll');
  } finally { b.close(); srv.close(); }
});
