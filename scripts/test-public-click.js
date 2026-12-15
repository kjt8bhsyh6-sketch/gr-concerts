// worker/src/click.js stores a sponsor click as sponsor. No network, no Miniflare.
// Run: node --test scripts/test-public-click.js
const test = require('node:test');
const assert = require('node:assert/strict');
const clickModule = import('../worker/src/click.js');

function clicksDb() {
  const rows = [];
  return {
    rows,
    prepare() {
      const stmt = {
        args: null,
        bind(...args) { stmt.args = args; return stmt; },
        async run() { rows.push(stmt.args); }
      };
      return stmt;
    }
  };
}

async function post(publicClick, category) {
  const db = clicksDb();
  const res = await publicClick(new Request('https://grhappenings.com/public/click', {
    method: 'POST',
    headers: { Origin: 'https://grhappenings.com', 'Content-Type': 'application/json' },
    body: JSON.stringify({ e: 'A Show', v: 'A Venue', u: 'https://tickets.example/show?ref=1', c: category, p: 'concerts' })
  }), { CLICKS: db });
  assert.equal(res.status, 204);
  assert.equal(db.rows.length, 1);
  return db.rows[0][6];
}

test('the click handler stores sponsor as sponsor and leaves the other categories', async () => {
  const { publicClick } = await clickModule;
  assert.equal(await post(publicClick, 'sponsor'), 'sponsor');
  assert.equal(await post(publicClick, 'affiliate'), 'affiliate');
  assert.equal(await post(publicClick, 'tickets'), 'tickets');
  assert.equal(await post(publicClick, 'venue'), 'venue');
  assert.equal(await post(publicClick, 'nope'), 'outbound');
});
