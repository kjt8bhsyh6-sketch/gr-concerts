// Staging approve-queue. Served only on grh-profiles-staging at /queue and /queue/api/*.
// Gated by a private-link token (QUEUE_LINK_TOKEN Worker secret). Cloudflare Access /
// Zero Trust is not used. Seeded test data only until QUEUE_LIVE_DATA=1 is set after
// a later, separate decision. Approve/Reject change KV status only — they never write concerts.js and never deploy.
//
// Staging hostname only:
//   https://grh-profiles-staging.grhappenings.workers.dev/queue
//   (covers /queue, /queue/, and /queue/api/*). Do not gate /health or /submit-event.

const SEED_PREFIX = "queue-seed:";
const PENDING_PREFIX = "pending:";

export const SEEDS = [
  {
    id: "seed-open-mic-adam",
    event: "Open Mic with Adam",
    venue: "Billy's Lounge",
    date: "2026-12-08",
    time: "20:00",
    source: "https://billyslounge.com/",
    sourceLabel: "billyslounge.com",
    name: "Jordan P.",
    email: "jordan.p@example.com",
    verifyState: "not_started",
    status: "pending",
    hint: "Approve is unavailable until this show is verified on the venue or promoter page.",
  },
  {
    id: "seed-sunday-jazz",
    event: "Sunday Jazz Jam",
    venue: "Speciation Artisan Ales",
    date: "2026-12-06",
    time: "15:00",
    source: "https://speciationartisanales.com/events",
    sourceLabel: "speciationartisanales.com/events",
    name: "Sam R.",
    email: "sam.r@example.com",
    verifyState: "verified",
    status: "pending",
    hint: "Primary page matches the date, time, and venue. Approve still does not publish — it only queues a concerts.js edit for review.",
  },
  {
    id: "seed-late-set",
    event: "Late Set Comedy",
    venue: "Dr. Grins (at The B.O.B.)",
    date: "2026-12-11",
    time: "22:00",
    source: "https://www.thebob.com/",
    sourceLabel: "thebob.com",
    name: "Alex K.",
    email: "alex.k@example.com",
    verifyState: "failed",
    status: "pending",
    hint: "The source page did not show this date. Reject, or ask the submitter for a better primary link. Do not list it unverified.",
  },
  {
    id: "seed-founders-open-mic",
    event: "Founders Open Mic – hosted by Big Jake Bootstrap",
    venue: "Founders Brewing Taproom",
    date: "2026-12-08",
    time: "18:30",
    source: "https://foundersbrewing.com/visit-connect/grand-rapids-taproom/",
    sourceLabel: "foundersbrewing.com",
    name: "Casey M.",
    email: "casey.m@example.com",
    verifyState: "not_started",
    status: "pending",
    hint: "Likely already on the calendar (weekly Tuesday open mic). Confirm before rejecting as a duplicate.",
  },
];

const escape = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

export const QUEUE_COOKIE = "grh_q";
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60;

export function timingSafeEqualStr(a, b) {
  const left = String(a ?? "");
  const right = String(b ?? "");
  const enc = new TextEncoder();
  const x = enc.encode(left);
  const y = enc.encode(right);
  const n = Math.max(x.length, y.length, 1);
  let diff = x.length ^ y.length;
  for (let i = 0; i < n; i++) {
    const xi = i < x.length ? x[i] : 0;
    const yi = i < y.length ? y[i] : 0;
    diff |= xi ^ yi;
  }
  return diff === 0;
}

export function readQueueCookie(req) {
  const raw = req.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k !== QUEUE_COOKIE) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      return part.slice(idx + 1).trim();
    }
  }
  return "";
}

export function queueCookieHeader(token) {
  return `${QUEUE_COOKIE}=${encodeURIComponent(token)}; Max-Age=${COOKIE_MAX_AGE}; Path=/queue; HttpOnly; Secure; SameSite=Strict`;
}

export function authorizeQueue(req, env = {}) {
  const expected = String(env.QUEUE_LINK_TOKEN || "");
  if (!expected) return { ok: false };
  const url = new URL(req.url);
  const fromQuery = (url.searchParams.get("t") || "").trim();
  const fromCookie = readQueueCookie(req);
  const provided = fromQuery || fromCookie;
  if (!provided || !timingSafeEqualStr(provided, expected)) return { ok: false };
  return { ok: true, via: fromQuery ? "query" : "cookie", setCookie: Boolean(fromQuery) };
}

export function liveDataEnabled(env) {
  return String(env.QUEUE_LIVE_DATA || "") === "1";
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      ...extra,
    },
  });
}

function html(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
      ...extra,
    },
  });
}

function denied(asHtml) {
  if (asHtml) {
    return html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Private queue</title></head><body><p>This queue is private.</p></body></html>`, 403);
  }
  return json({ error: "This queue is private." }, 403);
}

function withAuthCookie(res, auth) {
  if (!auth?.setCookie || !auth.ok) return res;
  const token = auth.token;
  if (!token) return res;
  const headers = new Headers(res.headers);
  headers.append("Set-Cookie", queueCookieHeader(token));
  return new Response(res.body, { status: res.status, headers });
}

function formatWhen(date, time) {
  const [y, m, d] = String(date).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const day = dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const [hh, mm] = String(time || "00:00").split(":").map(Number);
  const ampm = hh >= 12 ? "PM" : "AM";
  const h12 = ((hh + 11) % 12) + 1;
  const min = String(mm).padStart(2, "0");
  return `${day} · ${h12}:${min} ${ampm} ET`;
}

function publicRow(rec) {
  return {
    id: rec.id,
    event: rec.event,
    venue: rec.venue,
    date: rec.date,
    time: rec.time,
    when: formatWhen(rec.date, rec.time),
    source: rec.source,
    sourceLabel: rec.sourceLabel || rec.source,
    name: rec.name,
    email: rec.email,
    verifyState: rec.verifyState || "not_started",
    status: rec.status || "pending",
    hint: rec.hint || "",
    testData: true,
  };
}

async function ensureSeed(kv) {
  if (!kv) return;
  for (const seed of SEEDS) {
    const key = SEED_PREFIX + seed.id;
    const existing = await kv.get(key);
    if (!existing) {
      await kv.put(key, JSON.stringify({ ...seed, testData: true }));
    }
  }
}

async function readSeed(kv, id) {
  const raw = await kv.get(SEED_PREFIX + id);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function listSeedRows(kv) {
  await ensureSeed(kv);
  const rows = [];
  for (const seed of SEEDS) {
    const rec = await readSeed(kv, seed.id);
    rows.push(publicRow(rec || seed));
  }
  return rows;
}

// Even if live data is later enabled, this helper is the only place pending keys
// would be read. Until then it is unused on purpose.
async function listLivePending(kv) {
  const rows = [];
  if (!kv || typeof kv.list !== "function") return rows;
  let cursor;
  do {
    const page = await kv.list({ prefix: PENDING_PREFIX, cursor });
    for (const key of (page.keys || [])) {
      const raw = await kv.get(key.name);
      if (!raw) continue;
      try {
        const rec = JSON.parse(raw);
        rec.id = rec.id || key.name;
        rows.push(rec);
      } catch { /* skip bad rows */ }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return rows;
}

function counts(rows) {
  const visible = rows.filter(r => r.status === "pending");
  return {
    pending: visible.length,
    notStarted: visible.filter(r => r.verifyState === "not_started").length,
    verified: visible.filter(r => r.verifyState === "verified").length,
    failed: visible.filter(r => r.verifyState === "failed").length,
  };
}

function verifyLabel(state) {
  if (state === "verified") return { text: "Verified on primary: verified", short: "Verified", cls: "state-verified" };
  if (state === "failed") return { text: "Verify on primary: could not verify", short: "Could not verify", cls: "state-failed" };
  return { text: "Verify on primary: not started", short: "Not started", cls: "state-pending" };
}

function actionForms(row, which) {
  const canApprove = row.verifyState === "verified" && row.status === "pending";
  const approve = `<button type="submit" class="approve" name="action" value="approve"${canApprove ? "" : " disabled aria-disabled=\"true\""}>Approve</button>`;
  const reject = `<button type="submit" class="reject" name="action" value="reject"${row.status === "pending" ? "" : " disabled aria-disabled=\"true\""}>Reject</button>`;
  const verifyBtns = row.status !== "pending" ? "" : `<button type="submit" class="ghost" name="action" value="verify">Mark verified</button><button type="submit" class="ghost" name="action" value="fail">Could not verify</button>`;
  if (which === "mobile") {
    return `<form class="actions" method="post" action="/queue/api/submissions/${escape(row.id)}">${approve}${reject}${verifyBtns}</form>`;
  }
  return `<form class="actions" method="post" action="/queue/api/submissions/${escape(row.id)}">${approve}${reject}</form>`;
}

function renderCard(row) {
  const st = verifyLabel(row.verifyState);
  const reviewed = row.status !== "pending" ? `<p class="hint">Row status: ${escape(row.status)} (test data — not published).</p>` : "";
  return `<article class="card" aria-labelledby="e-${escape(row.id)}">
      <h3 id="e-${escape(row.id)}">${escape(row.event)} <span class="test-flag">TEST DATA</span></h3>
      <p class="meta"><span>${escape(row.venue)}</span><span>${escape(row.when)}</span></p>
      <a class="source" href="${escape(row.source)}" rel="noopener">Source: ${escape(row.sourceLabel)}</a>
      <p class="who">Submitted by ${escape(row.name)} · ${escape(row.email)} <span class="test-flag">fictional test</span></p>
      <div class="state ${st.cls}">${escape(st.text)}</div>
      ${actionForms(row, "mobile")}
      <p class="hint">${escape(row.hint)}</p>
      ${reviewed}
    </article>`;
}

function renderDeskRow(row) {
  const st = verifyLabel(row.verifyState);
  return `<tr>
          <td class="event">${escape(row.event)} <span class="test-flag">TEST DATA</span></td>
          <td>${escape(row.venue)}</td>
          <td>${escape(row.when)}</td>
          <td><a class="source" href="${escape(row.source)}" rel="noopener">${escape(row.sourceLabel)}</a></td>
          <td>${escape(row.name)} <span class="test-flag">fictional test</span><br><span style="color:var(--muted);font-size:.85rem">${escape(row.email)}</span></td>
          <td><span class="state ${st.cls}">${escape(st.short)}</span>
            <form class="actions verify-actions" method="post" action="/queue/api/submissions/${escape(row.id)}">
              ${row.status === "pending" ? `<button type="submit" class="ghost" name="action" value="verify">Mark verified</button><button type="submit" class="ghost" name="action" value="fail">Could not verify</button>` : ""}
            </form>
          </td>
          <td>${actionForms(row, "desk")}</td>
        </tr>`;
}

function pageCss() {
  return `:root{
  --bg:#f7f7fb;--text:#1b1b2f;--navy:var(--text);--navy-hover:#2c2c4e;
  --header:#14142a;--header-deep:#0e0e1c;
  --card:#fff;--line:#7a7a8c;--muted:#666;
  --focus:var(--navy);--error:#b91c1c;--error-bg:#fef2f2;--error-line:#fecaca;
  --ok:#166534;--ok-bg:#f0fdf4;--ok-line:#bbf7d0;
  --warn:#92400e;--warn-bg:#fff8e6;--warn-line:#f0d78c;
  --pending-bg:#eef0f6;--pending-ink:#1b1b2f;
}
*{box-sizing:border-box}
html{font-size:16px}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--text);line-height:1.45}
.skip{position:absolute;left:-999px;top:0;background:#fff;color:var(--navy);padding:.5rem .85rem;min-height:44px;z-index:100}
.skip:focus{left:8px;top:8px;outline:3px solid var(--focus);outline-offset:2px}
.mock-tag{position:fixed;top:0;right:0;background:#92400e;color:#fff;font-size:.7rem;font-weight:700;padding:.25rem .5rem;z-index:99;border-bottom-left-radius:6px}
.mast{color:#fff;background:linear-gradient(180deg,var(--header) 0%,var(--header-deep) 100%)}
header{padding:1.25rem .9rem .9rem}
header h1{margin:0;font-size:1.15rem;line-height:1.2;color:#fff;font-weight:700}
.subtitle{margin:.15rem 0 0;opacity:.92;font-size:.85rem}
main{max-width:1280px;margin:auto;padding:1rem}
.shell-note{background:var(--warn-bg);border:1px solid var(--warn-line);border-radius:8px;padding:.6rem .8rem;font-size:.85rem;color:#6b5300;margin:0 0 1rem}
.lede{margin:0 0 1rem;max-width:70ch}
h2{border-bottom:3px solid var(--navy);padding-bottom:.3rem;margin:0 0 1rem;font-size:1.25rem;line-height:1.2}
.summary{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 1rem}
.pill{min-height:44px;display:inline-flex;align-items:center;padding:0 .75rem;border-radius:8px;border:1px solid var(--line);background:var(--card);font-size:.85rem;font-weight:600}
.pill strong{margin-left:.35rem}
.list{display:flex;flex-direction:column;gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;box-shadow:0 1px 3px #0000000d}
.card h3{margin:0 0 4px;font-size:1.05rem;line-height:1.3;overflow-wrap:anywhere}
.meta,.who{margin:0;font-size:.95rem;overflow-wrap:anywhere}
.who{color:var(--muted);font-size:.9rem;margin-top:8px}
.meta span{display:block}
.source{display:inline-flex;align-items:center;min-height:44px;font-weight:700;color:var(--navy)}
.source:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.state{display:inline-flex;align-items:center;min-height:28px;padding:.15rem .55rem;border-radius:99px;border:1px solid;font-size:.75rem;font-weight:700;letter-spacing:.02em;margin:8px 0}
.state-pending{background:var(--pending-bg);border-color:var(--line);color:var(--pending-ink)}
.state-verified{background:var(--ok-bg);border-color:var(--ok-line);color:var(--ok)}
.state-failed{background:var(--error-bg);border-color:var(--error-line);color:var(--error)}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
button{font:inherit;font-size:.9rem;font-weight:600;line-height:1.2;min-height:44px;min-width:44px;padding:.5rem .85rem;border-radius:8px;border:1px solid var(--line);background:#f1f1f6;color:var(--text);cursor:pointer}
button.approve{background:var(--navy);border-color:var(--navy);color:#fff}
button.approve:hover{background:var(--navy-hover)}
button.reject{background:#fff;color:var(--error);border-color:var(--error)}
button.ghost{background:#fff;color:var(--navy);border-color:var(--navy)}
button[disabled]{opacity:.45;cursor:not-allowed}
button.approve[disabled]:hover{background:var(--navy)}
.hint{margin:8px 0 0;font-size:.8rem;color:var(--muted)}
.test-flag{display:inline-block;margin-left:.35rem;padding:.05rem .4rem;border-radius:6px;border:1px solid var(--warn-line);background:var(--warn-bg);color:#6b5300;font-size:.68rem;font-weight:800;letter-spacing:.03em;vertical-align:middle}
.desk-only{display:none}
footer{text-align:center;padding:1.5rem 1rem 2rem;color:var(--muted);font-size:.85rem;border-top:1px solid var(--line);margin-top:1.5rem}
.desk-table{width:100%;border-collapse:separate;border-spacing:0;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.desk-table th,.desk-table td{text-align:left;vertical-align:middle;padding:12px 16px;border-bottom:1px solid var(--line);font-size:.95rem}
.desk-table th{background:#f1f1f6;font-size:.8rem;letter-spacing:.03em;text-transform:uppercase;font-weight:700}
.desk-table tr:last-child td{border-bottom:0}
.desk-table td.event{font-weight:700;overflow-wrap:anywhere;max-width:22rem}
.desk-table .actions{margin:0;flex-wrap:wrap}
#live{min-height:1.2em;margin:0 0 1rem;font-size:.9rem;font-weight:600}
@media (min-width:900px){
  main{padding:1.25rem 1.5rem 2rem}
  header{padding:1.5rem 1.5rem 1rem}
  header h1{font-size:1.25rem}
  .mobile-only{display:none}
  .desk-only{display:block}
  .card{padding:20px}
}`;
}

export function renderQueuePage(rows, notice = "") {
  const c = counts(rows);
  const pendingRows = rows.filter(r => r.status === "pending");
  const reviewedRows = rows.filter(r => r.status !== "pending");
  const show = [...pendingRows, ...reviewedRows];
  const live = notice ? `<p id="live" role="status" aria-live="polite">${escape(notice)}</p>` : `<p id="live" role="status" aria-live="polite"></p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Approve queue (staging) — GR Happenings</title>
<style>${pageCss()}</style>
</head>
<body>
<a class="skip" href="#queue">Skip to submissions</a>
<div class="mock-tag">STAGING · test data · not live</div>
<div class="mast">
  <header>
    <h1>Grand Rapids Happenings</h1>
    <p class="subtitle">Private review queue — event submissions</p>
  </header>
</div>
<main>
  <p class="shell-note">Staging only, seeded test data. Names and emails are fictional. Nothing here is wired to the live calendar. Approve stays off until the listing is verified on a live primary source. Deploy to production still needs Bill’s yes. Real submissions from the public form are not listed. This page shows seeded test data only.</p>
  <p class="lede">Submissions from the public <code>submit.html</code> form land here for review. Each row is one event. Open the source link, confirm date, time, and venue on the primary page, then mark <strong>Verified on primary</strong> before Approve is available.</p>
  ${live}
  <h2 id="queue">Pending submissions <span class="muted" style="font-weight:600;color:var(--muted);font-size:1rem">(${c.pending})</span></h2>
  <div class="summary" aria-live="polite">
    <div class="pill">Not verified <strong>${c.notStarted}</strong></div>
    <div class="pill">Verified on primary <strong>${c.verified}</strong></div>
    <div class="pill">Could not verify <strong>${c.failed}</strong></div>
  </div>
  <div class="list mobile-only">
    ${show.map(renderCard).join("\n    ") || "<p>No submissions in the test queue.</p>"}
  </div>
  <div class="desk-only" role="region" aria-labelledby="queue">
    <table class="desk-table">
      <thead>
        <tr>
          <th scope="col">Event</th>
          <th scope="col">Venue</th>
          <th scope="col">Date</th>
          <th scope="col">Source</th>
          <th scope="col">Submitter</th>
          <th scope="col">Verify on primary</th>
          <th scope="col">Actions</th>
        </tr>
      </thead>
      <tbody>
        ${show.map(renderDeskRow).join("\n        ") || "<tr><td colspan=\"7\">No submissions in the test queue.</td></tr>"}
      </tbody>
    </table>
    <p class="hint">Approve is disabled until “Verified on primary.” Even then, it only marks the row approved — it does not write concerts.js or deploy. “Mark verified” / “Could not verify” are the only added controls vs the approved mockup, so a reviewer can change the verify state.</p>
  </div>
</main>
<footer>
  <p>By The Canasta Club LLC · Staging approve queue 2026-12-01 · Names and emails are fictional test data</p>
  <p>Privacy contact: bill.jenkins+gr@mail.grokbot.com · PO Box 140186, Grand Rapids, MI 49504</p>
</footer>
</body>
</html>`;
}

export async function applyAction(kv, id, action) {
  await ensureSeed(kv);
  const rec = await readSeed(kv, id);
  if (!rec) return { error: "Submission not found.", status: 404 };
  if (rec.status !== "pending" && action !== "verify" && action !== "fail") {
    return { error: "This row is no longer pending.", status: 409 };
  }
  if (action === "verify") rec.verifyState = "verified";
  else if (action === "fail") rec.verifyState = "failed";
  else if (action === "approve") {
    if (rec.verifyState !== "verified") return { error: "Verify on a primary source before approving.", status: 409 };
    rec.status = "approved";
  } else if (action === "reject") rec.status = "rejected";
  else return { error: "Unknown action.", status: 400 };
  rec.testData = true;
  await kv.put(SEED_PREFIX + rec.id, JSON.stringify(rec));
  return { ok: true, row: publicRow(rec) };
}

function wantsHtml(req) {
  const accept = req.headers.get("Accept") || "";
  const dest = req.headers.get("Sec-Fetch-Dest") || "";
  if (dest === "document") return true;
  if (accept.includes("text/html") && !accept.includes("application/json")) return true;
  return false;
}

export async function handleQueue(req, env, path) {
  const isApi = path.startsWith("/queue/api/");
  const isPage = path === "/queue" || path === "/queue/";
  const auth = authorizeQueue(req, env);
  if (!auth.ok) return denied(isPage || wantsHtml(req));
  auth.token = String(env.QUEUE_LINK_TOKEN || "");

  if (auth.setCookie && isPage && req.method === "GET") {
    return new Response(null, {
      status: 303,
      headers: {
        Location: "/queue",
        "Set-Cookie": queueCookieHeader(auth.token),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  }

  const kv = env.SUBMISSIONS;
  if (!kv) return withAuthCookie(json({ error: "Queue storage is not available." }, 500), auth);

  // Live pending records are never returned or mutated until QUEUE_LIVE_DATA=1
  // is set after a later, separate decision. The function exists so that switch is one flag.
  if (liveDataEnabled(env) && path === "/queue/api/live-pending") {
    const live = await listLivePending(kv);
    return withAuthCookie(json({ error: "Live submissions are not enabled for review yet.", count: live.length, testData: false }, 403), auth);
  }

  if (isPage && req.method === "GET") {
    const rows = await listSeedRows(kv);
    return withAuthCookie(html(renderQueuePage(rows)), auth);
  }

  if (path === "/queue/api/submissions" && req.method === "GET") {
    const rows = await listSeedRows(kv);
    return withAuthCookie(json({ ok: true, testData: true, liveData: false, submissions: rows, counts: counts(rows) }), auth);
  }

  const act = path.match(/^\/queue\/api\/submissions\/([A-Za-z0-9_-]+)$/);
  if (act && req.method === "POST") {
    const id = act[1];
    if (!id.startsWith("seed-") || liveDataEnabled(env) === false) {
      // Only seed ids may be changed while live data is off.
      if (!id.startsWith("seed-")) return withAuthCookie(json({ error: "Submission not found." }, 404), auth);
    }
    let action = "";
    const ct = req.headers.get("Content-Type") || "";
    if (ct.includes("application/json")) {
      let body = {};
      try { body = await req.json(); } catch { body = {}; }
      action = String(body.action || "");
    } else {
      const form = await req.formData();
      action = String(form.get("action") || "");
    }
    const result = await applyAction(kv, id, action);
    if (result.error) {
      if (wantsHtml(req)) {
        const rows = await listSeedRows(kv);
        return withAuthCookie(html(renderQueuePage(rows, result.error), result.status), auth);
      }
      return withAuthCookie(json({ error: result.error, testData: true }, result.status), auth);
    }
    if (wantsHtml(req) || ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
      const headers = {
        Location: "/queue",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
      };
      if (auth.setCookie) headers["Set-Cookie"] = queueCookieHeader(auth.token);
      return new Response(null, { status: 303, headers });
    }
    return withAuthCookie(json({ ok: true, testData: true, row: result.row }), auth);
  }

  if (isApi) return withAuthCookie(json({ error: "Not found." }, 404), auth);
  return denied(true);
}

export default { handleQueue, authorizeQueue, timingSafeEqualStr, renderQueuePage, SEEDS, liveDataEnabled, applyAction };
