// grh-render.js: what gets drawn, escaping, link safety, counts, and on-demand panels.
// Uses small made-up listings (scripts/grh-page-env.js); no network. Run: node scripts/test-grh-render.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, concert } = require('./grh-page-env.js');

const count = (s, re) => (s.match(re) || []).length;

test('first paint draws no listing rows; panels are empty shells', () => {
  const r = loadPage({ page: 'concerts', concerts: [concert({}), concert({ artist: 'B', date: '2026-12-11' })] });
  const html = r.els.root.innerHTML;
  assert.equal(count(html, /<article /g), 0);
  assert.equal(count(html, /class="week-panel"/g), 3);
});

test('result count is spoken from a live region outside the chapter bar', () => {
  const html = loadPage({ page: 'concerts', concerts: [concert({})] }).els.root.innerHTML;
  assert.match(html, /<p class="sr-only" id="result-live" role="status" aria-live="polite" aria-atomic="true">/);
  const bar = html.slice(html.indexOf('chapter-bar'), html.indexOf('id="result-live"'));
  assert.doesNotMatch(bar, /aria-live/);
  assert.ok(html.indexOf('id="result-live"') > html.indexOf('id="result-count"'));
});

test('titles and venues are escaped, never raw HTML', () => {
  const evil = '<img src=x onerror=alert(1)> "q" & more';
  const r = loadPage({ page: 'concerts', concerts: [concert({ artist: evil, venue: 'Bar "X" <b>' })] });
  const p = r.data.renderPanel('this', r.data.rows, {});
  assert.doesNotMatch(p.html, /<img src=x/);
  assert.doesNotMatch(p.html, /<b>/);
  assert.match(p.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(p.html, /data-venue="Bar &quot;X&quot; &lt;b&gt;"/);
});

test('safeUrl keeps plain http(s) links and rejects everything else', () => {
  const { safeUrl, safeSource } = loadPage({ page: 'concerts' }).data;
  assert.equal(safeUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(safeUrl('  http://example.com/x  '), 'http://example.com/x');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.test', 'https://a.test/x y', 'https://a.test/x\r\nURL:evil', '', null, undefined]) {
    assert.equal(safeUrl(bad), '#', String(bad));
    assert.equal(safeSource(bad), '', String(bad));
  }
});

test('a listing with no usable link shows no Tickets button and no # link', () => {
  const r = loadPage({ page: 'concerts', concerts: [
    concert({ artist: 'Good', link: 'https://example.com/good' }),
    concert({ artist: 'Bad', link: 'javascript:alert(1)', date: '2026-12-11' }),
    concert({ artist: 'Gone', link: '', date: '2026-12-12' })
  ] });
  const html = r.data.renderPanel('this', r.data.rows, {}).html;
  assert.equal(count(html, /class="btn-primary primary"/g), 1);
  assert.doesNotMatch(html, /href="#"/);
  assert.match(html, /href="https:\/\/example\.com\/good"/);
  const bad = r.data.rows.find((x) => x.title === 'Bad');
  assert.equal(bad.ticket.ok, false);
});

test('structured data carries no url for a listing with a bad link', () => {
  const r = loadPage({ page: 'concerts', concerts: [concert({ artist: 'Bad', link: 'javascript:alert(1)' })] });
  const text = r.ld.map((n) => n.textContent).join('');
  assert.doesNotMatch(text, /javascript:/);
  assert.doesNotMatch(text, /"url":"#"/);
});

test('summary lookup ignores case, accents, dashes and punctuation but never guesses wording', () => {
  const summaries = { concerts: { 'WICKED: Live! – Café Tour': 'Exact line.' }, patterns: [], genres: { Rock: 'Genre line.' } };
  const run = (artist) => loadPage({ page: 'concerts', concerts: [concert({ artist })], summaries }).data.rows[0].summary;
  assert.equal(run('Wicked live cafe tour'), 'Exact line.');
  assert.equal(run('wicked — live — cafe tour'), 'Exact line.');
  assert.notEqual(run('Wicked: The Musical'), 'Exact line.');
});

test('week counts equal the listings in each window', () => {
  const r = loadPage({ page: 'concerts', concerts: [
    concert({ date: '2026-12-08' }), concert({ artist: 'B', date: '2026-12-09' }),
    concert({ artist: 'C', date: '2026-12-15', week: 'next' }),
    concert({ artist: 'D', date: '2027-01-20', week: 'later' }), concert({ artist: 'E', date: '2027-02-02', week: 'later' }), concert({ artist: 'F', date: '2027-02-03', week: 'later' })
  ] });
  assert.deepEqual({ ...r.data.weekCounts }, { this: 2, next: 1, later: 3 });
  assert.equal(r.data.rows.length, 6);
  // past shows are dropped from every count
  const old = loadPage({ page: 'concerts', concerts: [concert({ date: '2026-11-01' }), concert({ artist: 'B', date: '2026-12-09' })] });
  assert.equal(old.data.rows.length, 1);
});

test('a long window is drawn in chunks and every listing is reachable', () => {
  const many = [];
  for (let i = 0; i < 60; i++) {
    const day = String(1 + (i % 28)).padStart(2, '0');
    many.push(concert({ artist: 'Act ' + i, week: 'later', date: (i < 28 ? '2027-02-' : '2027-03-') + day }));
  }
  const r = loadPage({ page: 'concerts', concerts: many });
  const list = r.data.rows.filter((x) => x.wk === 'later');
  assert.equal(list.length, 60);
  const p = r.data.renderPanel('later', list, {});
  const first = count(p.html, /<article /g);
  assert.ok(first >= 16 && first < 60, 'first batch is bounded: ' + first);
  assert.ok(p.chunks.length > 0);
  const rest = p.chunks.reduce((n, c) => n + count(c.html, /<article /g), 0);
  assert.equal(first + rest, 60);
  assert.equal(p.total, 60);
  assert.match(p.html, /data-total="60"/);
  assert.equal(p.chunks[p.chunks.length - 1].through, 60);
  // a filtered window gets a larger first batch but is still counted truthfully
  const f = r.data.renderPanel('later', list.slice(0, 10), { filtered: true });
  assert.equal(count(f.html, /<article /g), 10);
  assert.equal(f.chunks.length, 0);
});

test('an empty window says so, and an empty filtered window draws nothing', () => {
  const r = loadPage({ page: 'concerts', concerts: [concert({})] });
  assert.match(r.data.renderPanel('next', [], {}).html, /No shows next week\./);
  assert.equal(r.data.renderPanel('next', [], { filtered: true }).html, '');
});

test('seasonal events are grouped by season and keep their counts', () => {
  const r = loadPage({ page: 'seasonal', seasonal: [
    { type: 'Holiday', name: 'Lights', location: 'Park', when: 'Dec 1-31', sort: '2026-12-01', end: '2026-12-31', link: 'https://example.com/l' },
    { type: 'Market', name: 'Spring Fair', location: 'Hall', when: 'Apr 10', sort: '2027-04-10', link: 'https://example.com/s' }
  ] });
  const all = r.data.rows;
  assert.equal(all.length, 2);
  const p = r.data.renderPanel('all', all, {});
  assert.equal(count(p.html, /<article /g), 2);
  assert.match(p.html, /class="day-group season-group"/);
  assert.equal(p.total, 2);
});
