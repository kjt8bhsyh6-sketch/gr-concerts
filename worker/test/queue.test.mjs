// Approve-queue tests. No network, no npm packages.
// Run from worker/: node test/queue.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/index.js";
import { handleQueue, accessIdentity, SEEDS, renderQueuePage } from "../src/queue.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const JWT = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0IiwiZXhwIjoxfQ.sig";
const EMAIL = "reviewer@example.com";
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
  return { SUBMISSIONS: kv, ...extra };
}

function request(path, { method = "GET", jwt = JWT, email = EMAIL, body, json, form, accept } = {}) {
  const headers = {};
  if (jwt != null) headers["Cf-Access-Jwt-Assertion"] = jwt;
  if (email != null) headers["Cf-Access-Authenticated-User-Email"] = email;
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
  return new Request(ORIGIN + path, { method, headers, body: payload });
}

let pass = 0;
const t = async (name, fn) => { await fn(); pass++; console.log("ok -", name); };

await t("missing Access headers fail closed with no test names leaked", async () => {
  const kv = memoryKV();
  const res = await handleQueue(request("/queue", { jwt: "", email: "" }), envWith(kv), "/queue");
  assert.equal(res.status, 403);
  const text = await res.text();
  assert.match(text, /This queue is private/);
  assert.equal(text.includes("Jordan P."), false);
  assert.equal(text.includes("jordan.p@example.com"), false);
  assert.equal(text.includes("Open Mic with Adam"), false);
});

await t("API without Access headers returns 403 JSON and no rows", async () => {
  const kv = memoryKV();
  const res = await handleQueue(request("/queue/api/submissions", { jwt: null, email: null, accept: "application/json" }), envWith(kv), "/queue/api/submissions");
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error, "Access required");
  assert.equal(body.submissions, undefined);
});

await t("malformed JWT fails closed", async () => {
  const kv = memoryKV();
  const res = await handleQueue(request("/queue", { jwt: "not-a-jwt", email: EMAIL }), envWith(kv), "/queue");
  assert.equal(res.status, 403);
});

await t("allowlist rejects an email that is not listed", async () => {
  const kv = memoryKV();
  const res = await handleQueue(
    request("/queue"),
    envWith(kv, { QUEUE_ALLOWED_EMAILS: "aria@example.com,bill@example.com" }),
    "/queue",
  );
  assert.equal(res.status, 403);
});

await t("allowlist accepts a listed email", async () => {
  const kv = memoryKV();
  const res = await handleQueue(
    request("/queue"),
    envWith(kv, { QUEUE_ALLOWED_EMAILS: "reviewer@example.com" }),
    "/queue",
  );
  assert.equal(res.status, 200);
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
  // Sunday Jazz Jam is pre-verified, so its Approve is enabled
  assert.match(text, /Sunday Jazz Jam/);
  assert.equal(text.includes("fonts.googleapis"), false);
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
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

await t("/health and /submit-event stay off the Access check used by /queue", async () => {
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

await t("accessIdentity requires both a JWT-shaped assertion and an email", () => {
  const headers = (h) => ({ headers: { get: (k) => h[k] || h[k.toLowerCase()] || null } });
  assert.equal(accessIdentity(headers({}), {}).ok, false);
  assert.equal(accessIdentity(headers({ "Cf-Access-Jwt-Assertion": JWT }), {}).ok, false);
  assert.equal(accessIdentity(headers({ "Cf-Access-Authenticated-User-Email": EMAIL }), {}).ok, false);
  assert.equal(accessIdentity(headers({ "Cf-Access-Jwt-Assertion": JWT, "Cf-Access-Authenticated-User-Email": EMAIL }), {}).ok, true);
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
