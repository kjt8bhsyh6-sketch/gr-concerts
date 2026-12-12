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


const pressed = (sel) => "Array.from(document.querySelectorAll(" + JSON.stringify(sel) + ")).filter(t=>t.getAttribute('aria-pressed')==='true').map(t=>(t.querySelector('.tile-label,.pchip-label')||t).textContent.trim())";

for (const file of ['index.html', 'sports.html', 'seasonal.html']) {
  test('browser: ' + file + ' has no This Week/Next Week/Later tab bar; big boxes pick the dates', { skip: SKIP, timeout: 120000 }, async () => {
    const srv = await serve();
    const base = 'http://127.0.0.1:' + srv.address().port;
    const b = await openBrowser();
    try {
      await page(b, base, file, 1440, 900, false);
      assert.equal(await b.ev("document.querySelectorAll('.time-tab, .time-tabs, nav.time-tabs').length"), 0, 'tab bar removed');
      assert.equal(await b.ev("(()=>{const c=document.getElementById('result-count');const r=c.getBoundingClientRect();return r.width>0&&r.height>0&&/^Showing \\d+ /.test(c.textContent)})()"), true, 'result count visible: ' + await b.ev("document.getElementById('result-count').textContent"));
      assert.ok(await b.ev("document.querySelectorAll('.tile-grid .tile').length") >= 4, 'big selection boxes present');
      const landing = await b.ev("document.getElementById('result-count').textContent");
      const landingRows = await b.ev("document.querySelectorAll('#listings .week-panel:not([hidden]) .show-item').length");
      // split pane auto-selected the first visible row
      assert.equal(await b.ev("document.querySelector('.sp-pane').dataset.selected"), await b.ev("document.querySelector('#listings .week-panel:not([hidden]) .show-item').dataset.id"));

      const next = "document.querySelector('.tile[data-tile-week=next]')";
      if (await b.ev('!!' + next)) {
        await b.ev(next + '.click(); 1'); await sleep(500);
        const msg = await b.ev("document.getElementById('result-count').textContent");
        assert.match(msg, /Next Week/, file + ' Next week box: ' + msg);
        assert.deepEqual(await b.ev(pressed('.tile')), ['Next week']);
        assert.equal(await b.ev("Array.from(document.querySelectorAll('#listings .week-panel:not([hidden])')).map(p=>p.dataset.weekPanel).join(',')"), 'next');
        assert.ok(await b.ev("document.querySelectorAll('#listings .week-panel:not([hidden]) .show-item').length") > 0);
        assert.equal(await b.ev("document.querySelector('.sp-pane').dataset.selected"), await b.ev("document.querySelector('#listings .week-panel:not([hidden]) .show-item').dataset.id"), 'pane follows Next week');
        // press again: back to the default week
        await b.ev(next + '.click(); 1'); await sleep(500);
        assert.equal(await b.ev("document.getElementById('result-count').textContent"), landing, 'Next week pressed again returns to landing');
      }
      const tileRange = "document.querySelector('.tile[data-quick-from]')";
      // Clear resets a search filter
      await b.ev("(()=>{const q=document.querySelector('[data-filter=q]');q.value='annie';q.dispatchEvent(new Event('input',{bubbles:true}));})(); 1"); await sleep(500);
      await b.ev("document.querySelector('[data-clear]').click(); 1"); await sleep(500);
      assert.equal(await b.ev("document.getElementById('result-count').textContent"), landing, 'Clear resets search');
      // Clear also resets a date-range box
      await b.ev(tileRange + '.click(); 1'); await sleep(500);
      await b.ev("document.querySelector('[data-clear]').click(); 1"); await sleep(500);
      assert.equal(await b.ev("document.getElementById('result-count').textContent"), landing, 'Clear resets a date box');
      // a date-range box (Today or a month) then pressing it again resets
      await b.ev(tileRange + '.click(); 1'); await sleep(500);
      assert.match(await b.ev("document.getElementById('result-count').textContent"), / on | from /);
      await b.ev("document.querySelector('.tile[data-quick-from][aria-pressed=true]').click(); 1"); await sleep(500);
      assert.equal(await b.ev("document.getElementById('result-count').textContent"), landing, 'pressing the date box again returns to landing');
      assert.equal(await b.ev("document.querySelectorAll('#listings .week-panel:not([hidden]) .show-item').length"), landingRows);
      assert.equal(await b.ev('document.documentElement.scrollWidth<=innerWidth'), true, 'no sideways scroll');

      // phone: the swipe row keeps This Week / Later and they still switch windows
      await page(b, base, file, 390, 844, true);
      assert.equal(await b.ev("document.querySelectorAll('.time-tab, .time-tabs').length"), 0);
      const later = "document.querySelector('.phone-swipe .pchip-later')";
      if (await b.ev('!!' + later + ' && !' + later + '.hidden')) {
        await b.ev(later + '.click(); 1'); await sleep(500);
        assert.equal(await b.ev(later + ".getAttribute('aria-pressed')"), 'true', 'phone Later chip pressed');
        await b.ev("document.querySelector('.phone-swipe .pchip-this').click(); 1"); await sleep(500);
        assert.equal(await b.ev("document.querySelector('.phone-swipe .pchip-this').getAttribute('aria-pressed')"), 'true', 'phone This Week chip pressed');
      }
    } finally { b.close(); srv.close(); }
  });
}

test('pages load the new cache-bust stamp', () => {
  for (const f of ['index.html', 'sports.html', 'seasonal.html']) {
    const html = require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
    assert.doesNotMatch(html, /\?v=202612121845/);
    assert.match(html, /grh-ui\.js\?v=\d+/);
  }
});
