// Public events / dynamic categories / publish webhook tests (Spec v1). No network, no Miniflare, no npm packages.
// Run: node --test worker/test/public-events.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import worker from "../src/index.js";
import { buildEvents, parseCraftShows, CATEGORIES } from "../src/public-events.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const rd = f => fs.readFileSync(path.join(root, f), "utf8");
const ORIGIN = "https://grhappenings.com";
const NOW = new Date("2026-12-25T17:00:00Z");
const SECRET = "unit-test-webhook-secret-not-real";

class MemoryCache {
  constructor() { this.map = new Map(); this.deletes = []; this.puts = []; }
  k(req) { return typeof req === "string" ? req : req.url; }
  async match(req) { const r = this.map.get(this.k(req)); return r ? r.clone() : undefined; }
  async put(req, res) { this.puts.push(this.k(req)); this.map.set(this.k(req), res.clone()); }
  async delete(req) { this.deletes.push(this.k(req)); return this.map.delete(this.k(req)); }
}
function memoryKV() {
  const map = new Map();
  return { map, async get(k) { return map.has(k) ? map.get(k) : null; }, async put(k, v) { map.set(k, v); } };
}
function installFetch() {
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    calls.push(u.pathname);
    const f = u.pathname.replace(/^\//, "");
    if (!["concerts.js", "sports.js", "seasonal.js", "craft-shows.js", "venues.js"].includes(f)) return new Response("nope", { status: 404 });
    return new Response(rd(f), { status: 200 });
  };
  return calls;
}
function setup(extra = {}) {
  const cache = new MemoryCache();
  globalThis.caches = { default: cache };
  const calls = installFetch();
  const kv = memoryKV();
  const env = { SITE_URL: ORIGIN + "/", KV: kv, ...extra };
  return { cache, kv, env, calls };
}
const get = (p, headers = {}) => new Request(ORIGIN + p, { headers });

test("parseCraftShows reads the real repo craft-shows.js (multi-line single-quoted literals)", () => {
  const list = parseCraftShows(rd("craft-shows.js"));
  assert.equal(list.length, 7);
  const f = list[0];
  assert.equal(f.name, "Farmgirl Flea Spring Market");
  assert.equal(f.date, "2027-05-21");
  assert.equal(f.end, "2027-05-22");
  assert.equal(f.town, "Hudsonville");
  assert.equal(f.type, "Makers Market");
  assert.equal(f.hours, "Fri 4–8 PM · Sat 9 AM–4 PM");
  assert.ok(list.some(c => c.name === "Sandy Pines Craft & Vendor Show (Memorial Weekend)"));
});

test("parseCraftShows handles escapes, double quotes, comments and never evaluates code", () => {
  const src = "const CRAFT_SHOWS = [\n  { name: 'It\\'s \"quoted\"', date: \"2027-01-01\", n: 3, ok: true, x: null }, // c\n  /* b */ { name: 'B' },\n];";
  const list = parseCraftShows(src);
  assert.equal(list.length, 2);
  assert.equal(list[0].name, "It's \"quoted\"");
  assert.equal(list[0].date, "2027-01-01");
  assert.equal(list[0].n, 3);
  assert.throws(() => parseCraftShows("const CRAFT_SHOWS = [ { name: (() => 1)() } ];"));
  assert.equal(parseCraftShows("nothing").length, 0);
  const code = fs.readFileSync(path.join(root, "worker/src/public-events.js"), "utf8");
  assert.ok(!/\beval\s*\(|new Function\b/.test(code));
});

test("craft shows map into events per Spec v1 and past shows are filtered", async () => {
  const src = { concerts: rd("concerts.js"), sports: rd("sports.js"), seasonal: rd("seasonal.js"), craftShows: rd("craft-shows.js"), venues: rd("venues.js") };
  const ev = await buildEvents(src, NOW);
  const craft = ev.filter(e => e.corridor === "craft-shows");
  assert.equal(craft.length, 7);
  const f = craft.find(e => e.title === "Farmgirl Flea Spring Market");
  assert.deepEqual(f, {
    id: f.id, corridor: "craft-shows", title: "Farmgirl Flea Spring Market",
    start: "2027-05-21T16:00:00-04:00", end: "2027-05-22T23:59:59-04:00", allDay: false,
    venue: "Hudsonville Fairgrounds, 5235 Park Ave, Hudsonville", city: "Hudsonville",
    url: "https://www.farmgirlflea.com/spring-market", category: "Makers Market",
    timeText: "Fri 4–8 PM · Sat 9 AM–4 PM",
    priceText: "$10 Fri · $7 Sat · $15 weekend pass online (kids 12 & under and military/veterans free)",
  });
  assert.match(f.id, /^[0-9a-f]{16}$/);
  const digest = crypto.createHash("sha256").update(["craft-shows", f.title, f.start, f.venue].join("|")).digest("hex").slice(0, 16);
  assert.equal(f.id, digest);
  const sandy = craft.find(e => e.title.includes("Memorial"));
  assert.equal(sandy.start, "2027-05-29T11:00:00-04:00");
  assert.equal(sandy.end, undefined);
  const egr = craft.find(e => e.title === "East Grand Rapids Fine Art Fair");
  assert.equal(egr.allDay, true);
  assert.equal(egr.start, "2027-06-18T00:00:00-04:00");
  assert.equal(egr.end, "2027-06-20T23:59:59-04:00");
  assert.equal(egr.timeText, "Fri–Sun, Jun 18–20, 2027");
  // After the last show ends, none remain.
  const later = await buildEvents(src, new Date("2027-09-27T12:00:00Z"));
  assert.equal(later.filter(e => e.corridor === "craft-shows").length, 0);
  // During a multi-day show it stays listed through its end date.
  const during = await buildEvents(src, new Date("2027-05-22T16:00:00Z"));
  assert.ok(during.some(e => e.title === "Farmgirl Flea Spring Market"));
  for (const e of ev) assert.ok(["concerts", "sports", "seasonal", "craft-shows"].includes(e.corridor), e.corridor);
  for (const e of ev.filter(e => e.corridor !== "craft-shows")) assert.equal("priceText" in e, false);
});

test("GET /api/public/events stays a top-level array with legacy headers, plus additive corridor", async () => {
  const { env } = setup();
  const res = await worker.fetch(get("/api/public/events"), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(res.headers.get("Access-Control-Allow-Headers"), "Content-Type");
  assert.equal(res.headers.get("ETag"), null);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=600");
  const body = await res.json();
  assert.ok(Array.isArray(body));
  assert.ok(body.length > 0);
  const keys = ["id", "corridor", "title", "start", "allDay", "venue", "city", "url", "category", "timeText"];
  for (const e of body) for (const k of keys) assert.ok(k in e, k);
  assert.ok(body.some(e => e.corridor === "craft-shows"));
  const head = await worker.fetch(new Request(ORIGIN + "/api/public/events", { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  const opt = await worker.fetch(new Request(ORIGIN + "/api/public/events", { method: "OPTIONS" }), env);
  assert.equal(opt.status, 204);
});

test("GET /api/public/categories returns the manifest with ETag and 304 on If-None-Match", async () => {
  const { env, kv } = setup();
  await kv.put("content:stamp", JSON.stringify({ stamp: "202612250609", commit: "abc", published_at: "2026-12-25T06:11:23-05:00" }));
  const res = await worker.fetch(get("/api/public/categories"), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("ETag"), '"202612250609"');
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=600");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  const body = await res.json();
  assert.equal(body.version, 1);
  assert.equal(body.stamp, "202612250609");
  assert.equal(body.updated_at, "2026-12-25T06:11:23-05:00");
  assert.deepEqual(body.categories.map(c => c.slug), ["concerts", "sports", "craft-shows", "seasonal"]);
  assert.deepEqual(body.categories, CATEGORIES);
  const nm = await worker.fetch(get("/api/public/categories", { "If-None-Match": '"202612250609"' }), env);
  assert.equal(nm.status, 304);
  assert.equal(await nm.text(), "");
  const miss = await worker.fetch(get("/api/public/categories", { "If-None-Match": '"old"' }), env);
  assert.equal(miss.status, 200);
  // workers.dev style path without /api prefix
  const bare = await worker.fetch(get("/public/categories"), env);
  assert.equal(bare.status, 200);
});

test("categories stamp falls back to a stable content hash when KV is absent or empty", async () => {
  const a = setup({ KV: undefined });
  const ra = await (await worker.fetch(get("/api/public/categories"), a.env)).json();
  const b = setup({ KV: memoryKV() });
  const rb = await (await worker.fetch(get("/api/public/categories"), b.env)).json();
  assert.match(ra.stamp, /^c[0-9a-f]{16}$/);
  assert.equal(ra.stamp, rb.stamp);
  assert.equal(ra.updated_at, null);
});

test("GET /api/public/events?format=v2 returns the envelope; legacy cache key is separate", async () => {
  const { env, kv, cache } = setup();
  await kv.put("content:stamp", JSON.stringify({ stamp: "202612250609", published_at: "2026-12-25T06:11:23-05:00" }));
  const legacy = await (await worker.fetch(get("/api/public/events"), env)).json();
  const res = await worker.fetch(get("/api/public/events?format=v2"), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("ETag"), '"202612250609"');
  const body = await res.json();
  assert.equal(body.version, 1);
  assert.equal(body.stamp, "202612250609");
  assert.deepEqual(body.categories.map(c => c.slug), ["concerts", "sports", "craft-shows", "seasonal"]);
  assert.deepEqual(body.events, legacy);
  assert.ok(cache.map.has(ORIGIN + "/api/public/events"));
  assert.ok(cache.map.has(ORIGIN + "/api/public/events?format=v2"));
  const nm = await worker.fetch(get("/api/public/events?format=v2", { "If-None-Match": 'W/"202612250609"' }), env);
  assert.equal(nm.status, 304);
  const again = await (await worker.fetch(get("/api/public/events"), env)).json();
  assert.ok(Array.isArray(again));
});

async function signed(payload, { secret = SECRET, ts = Math.floor(Date.now() / 1000), badSig = false, headers = {} } = {}) {
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
  const sig = crypto.createHmac("sha256", secret).update(ts + "." + raw).digest("hex");
  return new Request(ORIGIN + "/api/internal/content-published", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-GRH-Timestamp": String(ts), "X-GRH-Signature": "sha256=" + (badSig ? "0".repeat(64) : sig), ...headers },
    body: raw,
  });
}
const PAYLOAD = { event: "grh.content.published", commit: "5f5cad7c6405b762c7c4a919b9b1c7f3f8a4b008", stamp: "202612251230", published_at: "2026-12-25T12:30:00-05:00", changed_files: ["craft-shows.js"], feeds: [] };

test("webhook rejects missing secret, bad/missing signature, and timestamp skew", async () => {
  let s = setup();
  assert.equal((await worker.fetch(await signed(PAYLOAD), s.env)).status, 503);
  s = setup({ PUBLISH_WEBHOOK_SECRET: SECRET });
  assert.equal((await worker.fetch(await signed(PAYLOAD, { badSig: true }), s.env)).status, 401);
  assert.equal((await worker.fetch(await signed(PAYLOAD, { secret: "wrong" }), s.env)).status, 401);
  assert.equal((await worker.fetch(await signed(PAYLOAD, { ts: Math.floor(Date.now() / 1000) - 301 }), s.env)).status, 401);
  assert.equal((await worker.fetch(await signed(PAYLOAD, { ts: Math.floor(Date.now() / 1000) + 301 }), s.env)).status, 401);
  const noTs = await signed(PAYLOAD);
  noTs.headers.delete("X-GRH-Timestamp");
  assert.equal((await worker.fetch(noTs, s.env)).status, 401);
  const noSig = await signed(PAYLOAD);
  noSig.headers.delete("X-GRH-Signature");
  assert.equal((await worker.fetch(noSig, s.env)).status, 401);
  // Body tampered after signing
  const t = await signed(PAYLOAD);
  const tampered = new Request(t.url, { method: "POST", headers: t.headers, body: JSON.stringify({ ...PAYLOAD, stamp: "x" }) });
  assert.equal((await worker.fetch(tampered, s.env)).status, 401);
  assert.equal((await worker.fetch(new Request(ORIGIN + "/api/internal/content-published", { method: "GET" }), s.env)).status, 405);
  assert.equal(s.kv.map.has("content:stamp"), false);
});

test("valid webhook purges and re-warms the three feeds and writes content:stamp", async () => {
  const { env, kv, cache } = setup({ PUBLISH_WEBHOOK_SECRET: SECRET });
  await kv.put("content:stamp", JSON.stringify({ stamp: "202612250609", published_at: "2026-12-25T06:11:23-05:00" }));
  await worker.fetch(get("/api/public/events"), env);
  await worker.fetch(get("/api/public/events?format=v2"), env);
  await worker.fetch(get("/api/public/categories"), env);
  const res = await worker.fetch(await signed(PAYLOAD), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, purged: ["/api/public/events", "/api/public/events?format=v2", "/api/public/categories"], warmed: true, stamp: "202612251230" });
  for (const p of ["/api/public/events", "/api/public/events?format=v2", "/api/public/categories"]) assert.ok(cache.deletes.includes(ORIGIN + p), "purged " + p);
  const stored = JSON.parse(kv.map.get("content:stamp"));
  assert.equal(stored.stamp, "202612251230");
  assert.equal(stored.commit, PAYLOAD.commit);
  assert.equal(stored.published_at, PAYLOAD.published_at);
  const cat = await worker.fetch(get("/api/public/categories"), env);
  assert.equal(cat.headers.get("ETag"), '"202612251230"');
  const cb = await cat.json();
  assert.equal(cb.stamp, "202612251230");
  assert.equal(cb.updated_at, PAYLOAD.published_at);
  const v2 = await (await worker.fetch(get("/api/public/events?format=v2"), env)).json();
  assert.equal(v2.stamp, "202612251230");
  assert.ok(v2.events.some(e => e.corridor === "craft-shows"));
  const legacy = await (await worker.fetch(get("/api/public/events"), env)).json();
  assert.ok(Array.isArray(legacy));
  const nm = await worker.fetch(get("/api/public/categories", { "If-None-Match": '"202612250609"' }), env);
  assert.equal(nm.status, 200);
});

test("a PoP holding a cached copy from an older stamp rebuilds once KV content:stamp changes", async () => {
  const { env, kv } = setup();
  await kv.put("content:stamp", JSON.stringify({ stamp: "A1", published_at: "2026-12-25T06:11:23-05:00" }));
  assert.equal((await worker.fetch(get("/api/public/categories"), env)).headers.get("ETag"), '"A1"');
  await kv.put("content:stamp", JSON.stringify({ stamp: "B2", published_at: "2026-12-25T12:30:00-05:00" }));
  const res = await worker.fetch(get("/api/public/categories"), env);
  assert.equal(res.headers.get("ETag"), '"B2"');
  assert.equal((await res.json()).stamp, "B2");
});

test("signed webhook with a non-publish event is rejected", async () => {
  const { env } = setup({ PUBLISH_WEBHOOK_SECRET: SECRET });
  assert.equal((await worker.fetch(await signed({ ...PAYLOAD, event: "other" }), env)).status, 400);
});
