// Approve-queue tests. No network, no npm packages.
// Run from worker/: node test/queue.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/index.js";
import {
  handleQueue,
  authorizeQueue,
  timingSafeEqualStr,
  QUEUE_COOKIE,
  SEEDS,
  renderQueuePage,
} from "../src/queue.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TOKEN = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567abcdefghijk";
const WRONG = "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz";
const ORIGIN = "https://grh-profiles-staging.grhappenings.workers.dev";

function memoryKV() {
  const map = new Map();
  const puts = [];
  return {
    puts,
    map,
    async get(k) { return map.has(k) ? map.get(k) : null; },
    async put(k, v) { map.set(k, v); puts.push({ key: k, value: v }); },
    async list({ prefix, cursor } = {}) {
      const keys = [...map.keys()].filter(k => !prefix || k.startsWith(prefix)).map(name => ({ name }));
      return { keys, list_complete: true, cursor: undefined };
    },
  };
}

function envWith(kv, extra = {}) {
  return { SUBMISSIONS: kv, QUEUE_LINK_TOKEN: TOKEN, ...extra };
}

function request(path, { method = "GET", auth = "cookie", token = TOKEN, body, json, form, accept } = {}) {
  const headers = {};
  let url = ORIGIN + path;
  if (auth === "cookie") headers["Cookie"] = `${QUEUE_COOKIE}=${encodeURIComponent(token)}`;
  if (auth === "query") {
    const u = new URL(url);
    u.searchParams.set("t", token);
    url = u.toString();
  }
  if (json) {
    headers["Content-Type"] = "application/json";
    headers["Accept"] = "application/json";
  }
  if (form) headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (accept) headers["Accept"] = accept;
  let payload;
  if (json) payload = JSON.stringify(json);
  else if (form) payload = form;
  else if (body) payload = body;
  return new Request(url, { method, headers, body: payload });
}

let pass = 0;
const t = async (name, fn) => { await fn(); pass++; console.log("ok -", name); };

await t("missing token fails closed with no test names leaked", async () => {
  const kv = memoryKV();
  const res = await handleQueue(request("/queue", { auth: "none" }), envWith(kv), "/queue");
  assert.equal(res.status, 403);
  const text = await res.text();
  assert.match(text, /This queue is private/);
  assert.equal(text.includes("Jordan P."), false);
  assert.equal(text.includes("jordan.p@example.com"), false);
  assert.equal(text.includes("Open Mic with Adam"), false);
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
});

await t("API without cookie returns 403 JSON and no rows", async () => {
  const kv = memoryKV();
  const res = await handleQueue(request("/queue/api/submissions", { auth: "none", accept: "application/json" }), envWith(kv), "/queue/api/submissions");
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error, "This queue is private.");
  assert.equal(body.submissions, undefined);
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
});

await t("wrong token fails closed", async () => {
  const kv = memoryKV();
  const res = await handleQueue(request("/queue", { auth: "cookie", token: WRONG }), envWith(kv), "/queue");
  assert.equal(res.status, 403);
  const viaQuery = await handleQueue(request("/queue", { auth: "query", token: WRONG }), envWith(kv), "/queue");
  assert.equal(viaQuery.status, 403);
});

await t("missing QUEUE_LINK_TOKEN fails closed even with a presented token", async () => {
  const kv = memoryKV();
  const res = await handleQueue(request("/queue"), envWith(kv, { QUEUE_LINK_TOKEN: "" }), "/queue");
  assert.equal(res.status, 403);
});

await t("Access headers alone are not accepted", async () => {
  const kv = memoryKV();
  const res = await worker.fetch(new Request(ORIGIN + "/queue", {
    headers: {
      "Cf-Access-Jwt-Assertion": "eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0IiwiZXhwIjoxfQ.sig",
      "Cf-Access-Authenticated-User-Email": "reviewer@example.com",
    },
  }), envWith(kv));
  assert.equal(res.status, 403);
});

await t("query token on GET /queue redirects and sets a strict cookie", async () => {
  const kv = memoryKV();
  const res = await handleQueue(request("/queue", { auth: "query" }), envWith(kv), "/queue");
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/queue");
  const cookie = res.headers.get("Set-Cookie") || "";
  assert.match(cookie, new RegExp(`^${QUEUE_COOKIE}=`));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\/queue/);
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal((await res.text()).includes("Open Mic with Adam"), false);
});

await t("authorized GET /queue renders seeded test rows and no real pending record", async () => {
  const kv = memoryKV();
  await kv.put("pending:2026-12-01T09:00:00-05:00:deadbeef", JSON.stringify({
    event: "REAL SECRET SHOW",
    venue: "Secret Hall",
    name: "Real Person",
    email: "real.person@not-test.example",
    date: "2026-12-20",
    time: "19:00",
    source: "https://example.com/real",
    status: "pending",
  }));
  const res = await handleQueue(request("/queue"), envWith(kv), "/queue");
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.match(text, /Open Mic with Adam/);
  assert.match(text, /jordan\.p@example\.com/);
  assert.match(text, /TEST DATA/);
  assert.match(text, /fictional test/);
  assert.match(text, /STAGING · test data/);
  assert.equal(text.includes("REAL SECRET SHOW"), false);
  assert.equal(text.includes("real.person@not-test.example"), false);
  assert.match(text, /disabled/);
  assert.match(text, /Sunday Jazz Jam/);
  assert.equal(text.includes("fonts.googleapis"), false);
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
});

await t("JSON list is marked testData and omits live pending keys", async () => {
  const kv = memoryKV();
  await kv.put("pending:x:1", JSON.stringify({ event: "HIDDEN", name: "Hidden", email: "hide@x.test", status: "pending" }));
  const res = await handleQueue(request("/queue/api/submissions", { accept: "application/json" }), envWith(kv), "/queue/api/submissions");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.testData, true);
  assert.equal(body.liveData, false);
  assert.equal(body.submissions.length, 4);
  assert.equal(body.submissions.every(r => r.testData), true);
  assert.equal(body.submissions.every(r => r.email.endsWith("@example.com")), true);
  assert.equal(JSON.stringify(body).includes("HIDDEN"), false);
});

await t("Approve is rejected until verified, then succeeds and does not write concerts.js", async () => {
  const kv = memoryKV();
  const denied = await handleQueue(
    request("/queue/api/submissions/seed-open-mic-adam", { method: "POST", json: { action: "approve" } }),
    envWith(kv),
    "/queue/api/submissions/seed-open-mic-adam",
  );
  assert.equal(denied.status, 409);
  const verify = await handleQueue(
    request("/queue/api/submissions/seed-open-mic-adam", { method: "POST", json: { action: "verify" } }),
    envWith(kv),
    "/queue/api/submissions/seed-open-mic-adam",
  );
  assert.equal(verify.status, 200);
  const ok = await handleQueue(
    request("/queue/api/submissions/seed-open-mic-adam", { method: "POST", json: { action: "approve" } }),
    envWith(kv),
    "/queue/api/submissions/seed-open-mic-adam",
  );
  assert.equal(ok.status, 200);
  const row = (await ok.json()).row;
  assert.equal(row.status, "approved");
  assert.equal(kv.puts.every(p => p.key.startsWith("queue-seed:")), true);
  const src = fs.readFileSync(path.join(root, "worker/src/queue.js"), "utf8");
  assert.equal(src.includes("writeFile"), false);
  assert.equal(src.includes("wrangler deploy"), false);
  assert.equal(src.includes("pages deploy"), false);
  assert.match(src, /never write concerts\.js/);
});

await t("Reject is allowed without verification and stays on a seed key", async () => {
  const kv = memoryKV();
  const res = await handleQueue(
    request("/queue/api/submissions/seed-late-set", { method: "POST", json: { action: "reject" } }),
    envWith(kv),
    "/queue/api/submissions/seed-late-set",
  );
  assert.equal(res.status, 200);
  assert.equal((await res.json()).row.status, "rejected");
  assert.ok(kv.puts.some(p => p.key === "queue-seed:seed-late-set"));
  assert.equal(kv.puts.some(p => p.key.startsWith("pending:")), false);
});

await t("A form POST redirects back to /queue", async () => {
  const kv = memoryKV();
  const res = await handleQueue(
    request("/queue/api/submissions/seed-late-set", {
      method: "POST",
      form: "action=reject",
      accept: "text/html",
    }),
    envWith(kv),
    "/queue/api/submissions/seed-late-set",
  );
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/queue");
});

await t("non-seed ids are not found while live data is off", async () => {
  const kv = memoryKV();
  const res = await handleQueue(
    request("/queue/api/submissions/pending-real-1", { method: "POST", json: { action: "approve" } }),
    envWith(kv),
    "/queue/api/submissions/pending-real-1",
  );
  assert.equal(res.status, 404);
});

await t("the worker entry route reaches /queue and /api/queue", async () => {
  const kv = memoryKV();
  const res = await worker.fetch(request("/queue"), envWith(kv));
  assert.equal(res.status, 200);
  const viaApi = await worker.fetch(request("/api/queue"), envWith(kv));
  assert.equal(viaApi.status, 200);
});

await t("/health and /submit-event stay off the queue token check", async () => {
  const kv = memoryKV();
  const health = await worker.fetch(new Request(ORIGIN + "/health"), envWith(kv));
  assert.equal(health.status, 200);
  const body = await health.json();
  assert.equal(body.ok, true);
  const sub = await worker.fetch(new Request(ORIGIN + "/submit-event", { method: "GET", headers: { Origin: "https://kjt8bhsyh6-sketch.github.io" } }), envWith(kv));
  assert.equal(sub.status, 405);
  const deniedQueue = await worker.fetch(new Request(ORIGIN + "/queue"), envWith(kv));
  assert.equal(deniedQueue.status, 403);
});

await t("authorizeQueue requires the secret and a matching query or cookie token", () => {
  const env = { QUEUE_LINK_TOKEN: TOKEN };
  const none = new Request(ORIGIN + "/queue");
  const cookie = new Request(ORIGIN + "/queue", { headers: { Cookie: `${QUEUE_COOKIE}=${TOKEN}` } });
  const query = new Request(ORIGIN + "/queue?t=" + encodeURIComponent(TOKEN));
  const wrong = new Request(ORIGIN + "/queue", { headers: { Cookie: `${QUEUE_COOKIE}=${WRONG}` } });
  assert.equal(authorizeQueue(none, env).ok, false);
  assert.equal(authorizeQueue(cookie, env).ok, true);
  assert.equal(authorizeQueue(cookie, env).via, "cookie");
  assert.equal(authorizeQueue(query, env).ok, true);
  assert.equal(authorizeQueue(query, env).via, "query");
  assert.equal(authorizeQueue(query, env).setCookie, true);
  assert.equal(authorizeQueue(wrong, env).ok, false);
  assert.equal(authorizeQueue(cookie, {}).ok, false);
});

await t("timingSafeEqualStr is true only for identical strings", () => {
  assert.equal(timingSafeEqualStr(TOKEN, TOKEN), true);
  assert.equal(timingSafeEqualStr(TOKEN, WRONG), false);
  assert.equal(timingSafeEqualStr("", ""), true);
  assert.equal(timingSafeEqualStr(TOKEN, TOKEN.slice(0, -1)), false);
  assert.equal(timingSafeEqualStr("a", "aa"), false);
});

await t("renderQueuePage includes TEST DATA flags and 44px targets, no web fonts", () => {
  const html = renderQueuePage(SEEDS.map(s => ({ ...s, when: "Tue, Dec 8, 2026 · 8:00 PM ET", testData: true, sourceLabel: s.sourceLabel, hint: s.hint })));
  assert.match(html, /min-height:44px/);
  assert.equal(html.includes("fonts.googleapis"), false);
  assert.match(html, /TEST DATA/);
  assert.match(html, /system-ui/);
});

await t("queue.js and index.js never deploy production or read concerts.js", () => {
  const q = fs.readFileSync(path.join(root, "worker/src/queue.js"), "utf8");
  const i = fs.readFileSync(path.join(root, "worker/src/index.js"), "utf8");
  assert.match(i, /handleQueue/);
  assert.equal(q.includes("grh-profiles\""), false);
  assert.equal(q.includes("wrangler deploy"), false);
  assert.equal(q.includes("concerts.js") && /writeFileSync|edit concerts/.test(q), false);
});

console.log("\n" + pass + " passed");
