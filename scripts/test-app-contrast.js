// Computed contrast on /app, and 200% text on the banner and header nav.
// Headless Chrome. Skips when Chrome or WebSocket is missing.
// Run: node --test scripts/test-app-contrast.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CHROME = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find((c) => spawnSync('which', [c]).status === 0);
const SKIP = !CHROME || typeof WebSocket === 'undefined' ? 'needs headless Chrome and a global WebSocket' : false;
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      let f = path.join(ROOT, p);
      if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function openBrowser() {
  const port = 9800 + Math.floor(Math.random() * 200);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'grh-contrast-'));
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 80; i++) {
    try { targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); if (targets.length) break; } catch (e) { /* booting */ }
    await sleep(200);
  }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const pend = {};
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; } };
  const send = (method, params) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
    return r.result.result.value;
  };
  const close = () => { try { ws.close(); } catch (e) { /* ignore */ } chrome.kill(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* ignore */ } };
  return { send, ev, close };
}

const PAIRS = `(() => {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const ratio = (a, b) => { const L1 = lum(a.r, a.g, a.b), L2 = lum(b.r, b.g, b.b); const hi = Math.max(L1, L2), lo = Math.min(L1, L2); return (hi + 0.05) / (lo + 0.05); };
  const parse = (s) => { const m = String(s || '').match(/rgba?\\((\\d+\\.?\\d*)[, ]+(\\d+\\.?\\d*)[, ]+(\\d+\\.?\\d*)(?:[, /]+(\\d+\\.?\\d*))?\\)/); if (!m) return null; return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] }; };
  const over = (fg, bg) => { const a = fg.a; return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 }; };
  const bgOf = (el) => {
    const chain = [];
    let n = el;
    while (n) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0.01) chain.push(c);
      if (c && c.a >= 0.99) break;
      n = n.parentElement;
    }
    let acc = { r: 246, g: 246, b: 248, a: 1 };
    for (let i = chain.length - 1; i >= 0; i--) acc = over(chain[i], acc);
    return acc;
  };
  const hex = (c) => '#' + [c.r, c.g, c.b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
  const rows = [];
  for (const el of document.querySelectorAll('body *')) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/\\s+/g, ' ').trim();
    if (!own) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    const fg = parse(cs.color);
    if (!fg) continue;
    const bg = bgOf(el);
    const px = parseFloat(cs.fontSize);
    const weight = parseInt(cs.fontWeight, 10) || 400;
    const large = px >= 24 || (px >= 18.66 && weight >= 700);
    const need = large ? 3 : 4.5;
    const got = ratio(fg, bg);
    rows.push({ t: own.slice(0, 48), fg: hex(fg), bg: hex(bg), px: Math.round(px * 10) / 10, weight, large, need, got: Math.round(got * 100) / 100, ok: got + 0.01 >= need });
  }
  const bounds = [];
  for (const sel of ['.ap-btn:not(.ap-btn-ghost)', '.ap-btn-ghost', '.app-banner-learn']) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const cs = getComputedStyle(el);
    const fill = bgOf(el);
    const parent = bgOf(el.parentElement);
    const edge = parse(cs.borderTopColor) || fill;
    const against = cs.backgroundColor && parse(cs.backgroundColor).a > 0.5 ? ratio(fill, parent) : ratio(edge, parent);
    bounds.push({ sel, got: Math.round(against * 100) / 100, ok: against + 0.01 >= 3 });
  }
  return { rows, bounds };
})()`;

const LAYOUT = `(() => {
  const vw = document.documentElement.clientWidth;
  const nav = document.querySelector('.section-nav, .app-nav');
  const items = nav ? [...nav.querySelectorAll('a, button')].filter((el) => el.getBoundingClientRect().height > 0) : [];
  const boxes = items.map((el) => { const r = el.getBoundingClientRect(); return { t: el.textContent.trim(), top: Math.round(r.top), left: r.left, right: r.right, bottom: r.bottom }; });
  const tops = boxes.map((b) => b.top);
  let overlap = false;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap = true;
  }
  const banner = document.querySelector('.app-banner');
  const txt = document.querySelector('.app-banner-txt');
  const br = banner ? banner.getBoundingClientRect() : null;
  const tr = txt ? txt.getBoundingClientRect() : null;
  return {
    navPast: boxes.filter((b) => b.right > vw + 1).map((b) => b.t),
    navOverlap: overlap,
    navRows: tops.length ? (Math.max(...tops) - Math.min(...tops) > 8 ? 2 : 1) : 0,
    bannerH: br ? Math.round(br.height) : 0,
    bannerPast: br ? br.right > vw + 1 : false,
    bannerOverflow: banner ? getComputedStyle(banner).overflow : '',
    textInside: br && tr ? tr.top >= br.top - 1 && tr.bottom <= br.bottom + 1 && tr.right <= br.right + 1 : true
  };
})()`;

async function go(b, url, width) {
  await b.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 800 });
  await b.send('Page.navigate', { url });
  for (let i = 0; i < 30; i++) { await sleep(150); if (await b.ev('document.readyState') === 'complete') break; }
  await sleep(500);
  await b.ev("document.documentElement.style.fontSize = ''");
}

test('app page text is at least 4.5:1, or 3:1 when large, and buttons meet 3:1', { skip: SKIP, timeout: 60000 }, async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await openBrowser();
  try {
    await b.send('Page.enable');
    const bad = [];
    for (const width of [390, 1280]) {
      await go(b, base + '/app.html', width);
      const data = await b.ev(PAIRS);
      for (const row of data.rows) if (!row.ok) bad.push(width + ' ' + JSON.stringify(row));
      for (const row of data.bounds) if (!row.ok) bad.push(width + ' boundary ' + JSON.stringify(row));
      const word = await b.ev("getComputedStyle(document.querySelector('.app-wordmark')).color");
      const heading = await b.ev("getComputedStyle(document.querySelector('.ap-final h2')).color");
      const ghost = await b.ev("getComputedStyle(document.querySelector('.ap-btn-ghost')).color");
      const solid = await b.ev("getComputedStyle(document.querySelector('.ap-btn:not(.ap-btn-ghost)')).color");
      assert.equal(word, 'rgb(255, 255, 255)', 'wordmark stays white at ' + width);
      assert.equal(heading, 'rgb(255, 255, 255)', 'closing heading stays white at ' + width);
      assert.equal(ghost, 'rgb(255, 253, 249)', 'ghost button stays cream at ' + width);
      assert.equal(solid, 'rgb(26, 18, 6)', 'sand button stays dark ink at ' + width);
    }
    assert.deepEqual(bad, [], bad.join('\n'));
  } finally { b.close(); srv.close(); }
});

test('default text keeps one nav row and the reserved banner height; 200% text does not clip or scroll sideways', { skip: SKIP, timeout: 60000 }, async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await openBrowser();
  try {
    await b.send('Page.enable');
    for (const [file, width, bannerH] of [['index.html', 320, 76], ['index.html', 390, 76], ['index.html', 1280, 52], ['app.html', 320, 0], ['app.html', 390, 0], ['app.html', 1280, 0]]) {
      await go(b, base + '/' + file, width);
      const lay = await b.ev(LAYOUT);
      assert.deepEqual(lay.navPast, [], file + ' ' + width + ' nav past the viewport');
      assert.equal(lay.navOverlap, false, file + ' ' + width + ' nav overlap');
      assert.equal(lay.navRows, 1, file + ' ' + width + ' nav rows');
      assert.equal(lay.bannerPast, false, file + ' ' + width + ' banner past the viewport');
      if (bannerH) assert.equal(lay.bannerH, bannerH, file + ' ' + width + ' banner ' + lay.bannerH);
    }
    for (const [file, width] of [['index.html', 320], ['index.html', 390], ['index.html', 1280], ['app.html', 390], ['app.html', 1280]]) {
      await go(b, base + '/' + file, width);
      await b.ev("document.documentElement.style.fontSize = '32px'");
      await sleep(50);
      const lay = await b.ev(LAYOUT);
      assert.deepEqual(lay.navPast, [], '200% ' + file + ' ' + width + ' nav past the viewport');
      assert.equal(lay.navOverlap, false, '200% ' + file + ' ' + width + ' nav overlap');
      assert.equal(lay.bannerPast, false, '200% ' + file + ' ' + width + ' banner past the viewport');
      if (file === 'index.html') {
        assert.notEqual(lay.bannerOverflow, 'hidden', '200% banner must not clip');
        assert.equal(lay.textInside, true, '200% banner text stays inside the strip');
        assert.ok(lay.bannerH >= (width >= 821 ? 52 : 76), '200% banner grew or held its minimum, got ' + lay.bannerH);
      }
    }
  } finally { b.close(); srv.close(); }
});
