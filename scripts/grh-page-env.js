// Test helper (not a test): runs the real grh-render.js / grh-ui.js in a bare Node context with a stub DOM,
// using small made-up listings so tests do not depend on live data. Nothing here touches the network.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');

function el() { return { innerHTML: '', textContent: '', dataset: {}, style: {}, setAttribute() {}, appendChild() {} }; }

// opts: { page, today, concerts, games, seasonal, sportsBios, summaries, withUi }
function loadPage(opts) {
  const page = opts.page || 'concerts';
  const els = { masthead: el(), root: el(), updated: el(), q: el() };
  const ld = [];
  const document = {
    body: { dataset: { page } },
    head: { appendChild(n) { ld.push(n); } },
    querySelector: (s) => (s === 'header.masthead' ? els.masthead : null),
    querySelectorAll: () => [],
    getElementById: (id) => ({ 'app-root': els.root, updated: els.updated, 'f-q': els.q })[id] || null,
    createElement: () => ({ setAttribute() {}, style: {}, dataset: {} }),
    addEventListener() {}
  };
  const ctx = {
    document,
    location: { href: 'https://x.test/', search: '?today=' + (opts.today || '2026-12-08'), hostname: 'x.test', hash: '' },
    URL, URLSearchParams, console, setTimeout, clearTimeout, Date, Object, Array, JSON, Math, String, RegExp, Number
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^const /gm, 'var ');
  const data = ['config.js', 'venues.js', 'ics.js'].map(read).join('\n;') + '\n;';
  vm.runInContext(data, ctx);
  const inject = [
    'var CONCERTS = ' + JSON.stringify(opts.concerts || []) + ';',
    'var GAMES = ' + JSON.stringify(opts.games || []) + ';',
    'var TEAMS = [];',
    'var SEASONAL = ' + JSON.stringify(opts.seasonal || []) + ';',
    'var BIOS = {};',
    'var SPORTS_BIOS = ' + JSON.stringify(opts.sportsBios || {}) + ';',
    'var SUMMARIES = ' + JSON.stringify(opts.summaries || {}) + ';',
    'var SPONSORS = ' + JSON.stringify(opts.sponsors || []) + ';'
  ].join('\n');
  vm.runInContext(inject, ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'grh-render.js'), 'utf8'), ctx);
  if (opts.withUi) vm.runInContext(fs.readFileSync(path.join(ROOT, 'grh-ui.js'), 'utf8'), ctx);
  return { ctx, els, data: ctx.GRH_DATA, logic: ctx.GRH_LOGIC, ld };
}

function concert(over) {
  return Object.assign({ week: 'this', artist: 'Test Band', venue: 'The Intersection', date: '2026-12-10', time: '8:00 PM', genre: 'Rock', link: 'https://example.com/t' }, over);
}

module.exports = { loadPage, concert, ROOT };
