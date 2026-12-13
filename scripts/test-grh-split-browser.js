// Browser checks for the split-pane v1: auto-select, click-lock, arrow keys, nearby places, phone whole-card tap.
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


const SEL = "document.querySelector('.sp-pane').dataset.selected";
const ROWS = "Array.from(document.querySelectorAll('#listings .week-panel:not([hidden]) .show-item'))";
async function mouse(b, type, x, y) { await b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, pointerType: 'mouse' }); }
async function centerOf(b, expr) { await b.ev('(' + expr + ").scrollIntoView({block:'center'}); 1"); await sleep(150); return b.ev('(()=>{const r=(' + expr + ').getBoundingClientRect();return {x:r.left+Math.min(r.width/2,200),y:r.top+r.height/2}})()'); }

for (const [w, h] of [[1440, 900], [800, 900]]) {
  test('browser split-pane ' + w + 'px: auto-select, click-lock, arrow keys, nearby, no venue chip', { skip: SKIP, timeout: 120000 }, async () => {
    const srv = await serve();
    const base = 'http://127.0.0.1:' + srv.address().port;
    const b = await openBrowser();
    try {
      for (const file of ['index.html', 'sports.html', 'seasonal.html']) {
        await page(b, base, file, w, h, false);
        assert.equal(await b.ev("document.body.classList.contains('has-split')"), true, file);
        assert.equal(await b.ev(SEL), await b.ev(ROWS + '[0].dataset.id'), file + ' first visible row auto-selected');
        assert.ok(await b.ev("document.querySelector('.sp-body .sp-title').textContent.length > 0"), file + ' pane filled');
        assert.equal(await b.ev("getComputedStyle(document.querySelector('.sp-pane')).position"), 'sticky');
        assert.equal(await b.ev('document.documentElement.scrollWidth <= innerWidth'), true, file + ' no horizontal overflow');
        // no quick-fact chip repeats the venue
        assert.equal(await b.ev("(()=>{const v=(document.querySelector('.sp-venue')||{}).textContent||'';return Array.from(document.querySelectorAll('.sp-qf .val')).some(x=>v&&x.textContent.trim()===v.trim())})()"), false);
      }
      await page(b, base, 'index.html', w, h, false);
      // click-lock: click row 2, then hover row 3 -> still row 2
      const id2 = await b.ev(ROWS + '[1].dataset.id');
      let p = await centerOf(b, ROWS + "[1].querySelector('.show-sub')");
      await mouse(b, 'mouseMoved', p.x, p.y); await mouse(b, 'mousePressed', p.x, p.y); await mouse(b, 'mouseReleased', p.x, p.y);
      await sleep(200);
      assert.equal(await b.ev(SEL), id2, 'click selects row 2');
      assert.equal(await b.ev("window.GRHSplit.state.locked"), true);
      p = await centerOf(b, ROWS + "[2].querySelector('.show-sub')");
      await mouse(b, 'mouseMoved', p.x, p.y); await sleep(400);
      assert.equal(await b.ev(SEL), id2, 'hovering row 3 does not switch');
      // title button selects instead of opening the inline liner
      await b.ev(ROWS + "[2].querySelector('.show-title-btn').click(); 1");
      assert.equal(await b.ev(SEL), await b.ev(ROWS + '[2].dataset.id'));
      assert.equal(await b.ev("document.querySelectorAll('#listings .liner-note:not([hidden])').length"), 0);
      // arrow keys step (focus on body)
      await b.ev('document.activeElement && document.activeElement.blur(); 1');
      await b.key('ArrowDown');
      assert.equal(await b.ev(SEL), await b.ev(ROWS + '[3].dataset.id'), 'ArrowDown');
      await b.key('ArrowUp'); await b.key('ArrowUp');
      assert.equal(await b.ev(SEL), id2, 'ArrowUp twice');
      // arrows inside the search box do nothing
      await b.ev("document.querySelector('[data-filter=q]').focus(); 1");
      await b.key('ArrowDown');
      assert.equal(await b.ev(SEL), id2, 'search box keeps arrow keys');
      // Next button
      await b.ev("document.querySelector('[data-sp-step=\"1\"]').click(); 1");
      assert.equal(await b.ev(SEL), await b.ev(ROWS + '[2].dataset.id'));
      // nearby block for a venue with coordinates (Van Andel Arena / any matched venue)
      const ok = await b.ev("(async()=>{for(const r of " + ROWS + "){window.GRHSplit.select(r.dataset.id,{lock:true});for(let i=0;i<20;i++){await new Promise(z=>setTimeout(z,100));const n=document.querySelector('.sp-pane .sp-near[data-ready]');if(n) return {park:n.querySelectorAll('.sp-place-k').length&&n.querySelectorAll('.sp-place-k')[0].textContent, food:Array.from(n.querySelectorAll('.sp-place-k')).slice(1).map(x=>x.textContent), osm:/OpenStreetMap/.test(n.textContent)}; if(!document.querySelector('.sp-pane .sp-near')) break;}}return null})()");
      assert.ok(ok, 'some visible listing has a nearby block');
      assert.equal(ok.park, 'Parking');
      assert.ok(ok.food.length >= 1 && ok.food.every((k) => k === 'Dinner' || k === 'Drinks'));
      assert.equal(ok.osm, true);
      // action bar: Tickets + 4 equal buttons, all >= 44px, text not clipped
      assert.equal(await b.ev("(()=>{const bs=Array.from(document.querySelectorAll('.sp-pane .sp-row .sp-act'));return bs.every(x=>x.getBoundingClientRect().height>=44 && x.scrollWidth<=x.clientWidth+1)})()"), true, 'action buttons 44px, no clipping');
      // filter change that hides the selected row re-selects the first visible one
      await b.ev("(()=>{const q=document.querySelector('[data-filter=q]');q.value='zzzz-no-match';q.dispatchEvent(new Event('input',{bubbles:true}));})(); 1");
      await sleep(600);
      await b.ev("(()=>{const q=document.querySelector('[data-filter=q]');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}));})(); 1");
      await sleep(600);
      assert.equal(await b.ev(SEL), await b.ev(ROWS + '[0].dataset.id'), 'pane re-selects first visible after filters change');
    } finally { b.close(); srv.close(); }
  });
}

test('browser phone 390px: whole-card tap opens the sheet; card Tickets goes straight through', { skip: SKIP, timeout: 120000 }, async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await openBrowser();
  try {
    for (const file of ['index.html', 'sports.html', 'seasonal.html']) {
      await page(b, base, file, 390, 844, true);
      assert.equal(await b.ev("document.body.classList.contains('has-split')"), false);
      assert.equal(await b.ev('document.documentElement.scrollWidth <= innerWidth'), true, file + ' no horizontal overflow');
      await b.ev(ROWS + "[0].querySelector('.show-sub').scrollIntoView({block:'center'}); 1");
      const y0 = await b.ev('scrollY');
      await b.ev(ROWS + "[0].querySelector('.show-sub').click(); 1");
      await sleep(500);
      assert.equal(await b.ev("!document.getElementById('dsheet').hidden && !!document.querySelector('#dsheet .sp-title')"), true, file + ' sheet open');
      assert.equal(await b.ev("document.querySelector('#dsheet .sp-title').textContent"), await b.ev("GRH_DATA.itemsById[" + ROWS + "[0].dataset.id].title"), file + ' right listing');
      assert.equal(await b.ev("document.querySelectorAll('#dsheet .sp-row .sp-act').length >= 2 && !!document.querySelector('#dsheet .sp-foot, #dsheet .dsheet-foot .sp-actions')"), true);
      assert.equal(await b.ev('scrollY'), y0, 'scroll position kept');
      await b.key('Escape');
      await sleep(400);
      assert.equal(await b.ev("document.getElementById('dsheet').hidden"), true, 'Escape closes');
      // Tickets on the card never opens the sheet
      const hasT = await b.ev("(()=>{const a=document.querySelector('#listings .week-panel:not([hidden]) .show-item .show-actions a.btn-primary'); if(!a) return false; a.addEventListener('click',e=>e.preventDefault(),{once:true}); a.click(); return true})()");
      if (hasT) { await sleep(400); assert.equal(await b.ev("document.getElementById('dsheet').hidden"), true, file + ' tickets bypasses the sheet'); }
    }
  } finally { b.close(); srv.close(); }
});
