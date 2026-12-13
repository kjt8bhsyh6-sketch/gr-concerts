// Direct event deep links (Bill, 2026-12-12): ?event=<id> and #<id> open the listing on load, on /, /sports and /seasonal.
//   - Wide (split-pane, >= 700px): the pane shows and locks that listing, its row is highlighted and scrolled into view.
//   - Phone: the card is scrolled into view and the bottom sheet opens on it; closing returns to the list.
//   - Facebook adds utm_* / fbclid; those never break the link. Unknown / expired ids fall back quietly (0 console errors).
//   - Share builds the same canonical link (?event=<id>).
// Runs the real pages in headless Chrome over a throwaway local static server. Skips itself when Chrome or WebSocket are missing.
// Run: node --test scripts/test-grh-deeplink-browser.js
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
const UTM = 'utm_source=facebook&utm_medium=social&utm_campaign=test&fbclid=test';
const PAGES = [
  { file: 'index.html', route: '/', canon: 'https://grhappenings.com/' },
  { file: 'sports.html', route: '/sports.html', canon: 'https://grhappenings.com/sports' },
  { file: 'seasonal.html', route: '/seasonal.html', canon: 'https://grhappenings.com/seasonal' }
];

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
  const port = 9800 + Math.floor(Math.random() * 400);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'grh-deeplink-test-'));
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
  const errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 200));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + JSON.stringify(m.params.args).slice(0, 200));
  };
  const send = (method, params) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) throw new Error('page error: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result.result.value;
  };
  const key = async (k) => {
    const code = { Escape: 27, ArrowDown: 40, ArrowUp: 38 }[k] || 0;
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code });
  };
  await send('Runtime.enable');
  await send('Page.enable');
  const close = () => { try { ws.close(); } catch (e) { /* ignore */ } chrome.kill(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* ignore */ } };
  return { send, ev, key, errors, close };
}

async function load(b, url, w, h, mobile) {
  await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
  await b.send('Page.navigate', { url });
  for (let i = 0; i < 40; i++) { await sleep(250); if (await b.ev("!!document.querySelector('.show-item')")) break; }
  await sleep(700);
}

const VIS_ROWS = "Array.from(document.querySelectorAll('#listings .week-panel:not([hidden]) .show-item'))";
const SEL = "document.querySelector('.sp-pane').dataset.selected";
const inView = (rowExpr) => "(()=>{const r=" + rowExpr + ".getBoundingClientRect();return r.bottom>0&&r.top<innerHeight})()";

// A deep link target that is not the first row: one well down the default list, and the very last listing on the page.
async function pickTargets(b, base, page, w, h, mobile) {
  await load(b, base + '/' + page.file, w, h, mobile);
  return b.ev("(()=>{const rows=" + VIS_ROWS + ";const ids=Object.keys(GRH_DATA.itemsById).filter(i=>GRH_DATA.itemsById[i].kind!=='note');return {first:rows[0].dataset.id,mid:rows[Math.min(4,rows.length-1)].dataset.id,far:ids[ids.length-1],title:id=>0}})()");
}

for (const [w, h] of [[1440, 900], [800, 900]]) {
  test('deep links ' + w + 'px: ?event= and #id open and lock the listing in the pane (/, /sports, /seasonal)', { skip: SKIP, timeout: 240000 }, async () => {
    const srv = await serve();
    const base = 'http://127.0.0.1:' + srv.address().port;
    const b = await openBrowser();
    try {
      for (const page of PAGES) {
        const t = await pickTargets(b, base, page, w, h, false);
        assert.notEqual(t.mid, t.first, page.file + ' target is not the first row');
        for (const id of [t.mid, t.far]) {
          for (const url of [
            base + '/' + page.file + '?event=' + encodeURIComponent(id) + '&' + UTM,
            base + '/' + page.file + '?' + UTM + '#' + encodeURIComponent(id),
            base + '/' + page.file + '#' + encodeURIComponent(id)
          ]) {
            b.errors.length = 0;
            await load(b, url, w, h, false);
            const label = page.file + ' ' + url.replace(base, '');
            assert.equal(await b.ev("document.body.classList.contains('has-split')"), true, label);
            assert.equal(await b.ev(SEL), id, label + ' pane shows the linked listing');
            assert.equal(await b.ev('window.GRHSplit.state.locked'), true, label + ' locked');
            assert.equal(await b.ev("document.querySelector('.show-item.sp-sel').dataset.id"), id, label + ' row highlighted');
            assert.equal(await b.ev(inView("document.querySelector('.show-item.sp-sel')")), true, label + ' row scrolled into view');
            assert.equal(await b.ev("document.querySelector('.sp-pane .sp-title').textContent"), await b.ev('GRH_DATA.itemsById[' + JSON.stringify(id) + '].title'), label + ' pane title');
            assert.equal(await b.ev('document.documentElement.scrollWidth <= innerWidth'), true, label + ' no horizontal overflow');
            assert.equal(await b.ev("document.querySelectorAll('#listings .liner-note:not([hidden])').length"), 0, label + ' no inline liner opened');
            assert.deepEqual(b.errors, [], label + ' no console errors');
          }
        }
        // Share builds the same canonical link, with no utm_* / fbclid
        await load(b, base + '/' + page.file + '?event=' + encodeURIComponent(t.mid) + '&' + UTM, w, h, false);
        await b.ev("(()=>{window.__shared='';Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true});Object.defineProperty(navigator,'share',{value:undefined,configurable:true});window.prompt=(m,u)=>{window.__shared=u};})(); 1");
        await b.ev("document.querySelector('.sp-pane [data-share]').click(); 1");
        await sleep(300);
        assert.equal(await b.ev('window.__shared'), page.canon + '?event=' + encodeURIComponent(t.mid), page.file + ' Share link');
        assert.equal(await b.ev('window.__shared'), await b.ev('GRH_DATA.eventUrl(' + JSON.stringify(t.mid) + ')'));
        // keyboard still steps from the linked listing, and the address bar follows without adding history
        const hist = await b.ev('history.length');
        await b.ev('document.activeElement && document.activeElement.blur(); 1');
        const atEnd = await b.ev(VIS_ROWS + '.map(r=>r.dataset.id).indexOf(' + JSON.stringify(t.mid) + ') === ' + VIS_ROWS + '.length - 1');
        await b.key(atEnd ? 'ArrowUp' : 'ArrowDown');
        const next = await b.ev(SEL);
        assert.notEqual(next, t.mid, page.file + ' arrow key moves on');
        assert.equal(await b.ev('location.search'), '?event=' + encodeURIComponent(next), page.file + ' URL follows the selection, utm/fbclid dropped');
        assert.equal(await b.ev('location.hash'), '');
        assert.equal(await b.ev('history.length'), hist, page.file + ' no extra history entries');
        // unknown and expired ids: normal default selection, no console errors
        for (const bad of ['?event=show-no-such-listing-2020-01-01&' + UTM, '?event=%E0%A4%A', '#no-such-listing', '?event=', '?' + UTM + '#listings']) {
          b.errors.length = 0;
          await load(b, base + '/' + page.file + bad, w, h, false);
          assert.equal(await b.ev(SEL), await b.ev(VIS_ROWS + '[0].dataset.id'), page.file + ' ' + bad + ' falls back to the first row');
          assert.equal(await b.ev('window.GRHSplit.state.locked'), false, page.file + ' ' + bad + ' not locked');
          assert.deepEqual(b.errors, [], page.file + ' ' + bad + ' no console errors');
        }
      }
      // places-gr.json is never fetched and no nav.time-tabs came back
      assert.equal(await b.ev("document.querySelectorAll('nav.time-tabs').length"), 0);
    } finally { b.close(); srv.close(); }
  });
}

test('deep links 390px: ?event= and #id scroll to the card and open the bottom sheet (/, /sports, /seasonal)', { skip: SKIP, timeout: 240000 }, async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await openBrowser();
  try {
    for (const page of PAGES) {
      const t = await pickTargets(b, base, page, 390, 844, true);
      for (const id of [t.mid, t.far]) {
        for (const url of [
          base + '/' + page.file + '?event=' + encodeURIComponent(id) + '&' + UTM,
          base + '/' + page.file + '?' + UTM + '#' + encodeURIComponent(id),
          base + '/' + page.file + '#' + encodeURIComponent(id)
        ]) {
          b.errors.length = 0;
          await load(b, url, 390, 844, true);
          const label = page.file + ' ' + url.replace(base, '');
          assert.equal(await b.ev("document.body.classList.contains('has-split')"), false, label);
          assert.equal(await b.ev("!document.getElementById('dsheet').hidden && !!document.querySelector('#dsheet .sp-title')"), true, label + ' sheet open');
          assert.equal(await b.ev("document.querySelector('#dsheet .sp-title').textContent"), await b.ev('GRH_DATA.itemsById[' + JSON.stringify(id) + '].title'), label + ' sheet shows the linked listing');
          assert.equal(await b.ev(inView("document.querySelector('.show-item[data-id=\"" + id + "\"]')")), true, label + ' card scrolled into view');
          assert.equal(await b.ev('document.documentElement.scrollWidth <= innerWidth'), true, label + ' no horizontal overflow');
          assert.deepEqual(b.errors, [], label + ' no console errors');
        }
      }
      // closing the sheet returns to the list (card still in view, sheet hidden)
      await load(b, base + '/' + page.file + '?event=' + encodeURIComponent(t.mid) + '&' + UTM, 390, 844, true);
      await b.key('Escape');
      await sleep(450);
      assert.equal(await b.ev("document.getElementById('dsheet').hidden"), true, page.file + ' Escape closes the sheet');
      assert.equal(await b.ev("!document.documentElement.classList.contains('dsheet-lock') && !document.querySelector('[inert]')"), true, page.file + ' page interactive again');
      assert.equal(await b.ev(inView("document.querySelector('.show-item[data-id=\"" + t.mid + "\"]')")), true, page.file + ' back on the list at the card');
      // Share inside the sheet gives the canonical link
      await load(b, base + '/' + page.file + '?event=' + encodeURIComponent(t.mid) + '&' + UTM, 390, 844, true);
      await b.ev("(()=>{window.__shared='';Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true});Object.defineProperty(navigator,'share',{value:undefined,configurable:true});window.prompt=(m,u)=>{window.__shared=u};})(); 1");
      await b.ev("document.querySelector('#dsheet [data-share]').click(); 1");
      await sleep(300);
      assert.equal(await b.ev('window.__shared'), page.canon + '?event=' + encodeURIComponent(t.mid), page.file + ' sheet Share link');
      // unknown / expired ids: plain list, no sheet, no console errors
      for (const bad of ['?event=show-no-such-listing-2020-01-01&' + UTM, '#no-such-listing', '?event=']) {
        b.errors.length = 0;
        await load(b, base + '/' + page.file + bad, 390, 844, true);
        assert.equal(await b.ev("document.getElementById('dsheet') ? document.getElementById('dsheet').hidden : true"), true, page.file + ' ' + bad + ' no sheet');
        assert.ok(await b.ev("document.querySelectorAll('.show-item').length > 0"), page.file + ' ' + bad + ' list shown');
        assert.deepEqual(b.errors, [], page.file + ' ' + bad + ' no console errors');
      }
    }
  } finally { b.close(); srv.close(); }
});
