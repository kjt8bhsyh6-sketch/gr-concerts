// Public read-only events feed: GET /api/public/events (for Bill's "Local event planner" iPhone app).
// Same data visitors already see (concerts.js, sports.js, seasonal.js, craft-shows.js, venues.js), upcoming only, no user/profile data.
// Dynamic categories (Spec v1): GET /api/public/categories and GET /api/public/events?format=v2 (envelope), plus the
// HMAC-signed publish webhook POST /api/internal/content-published that purges + re-warms the edge cache and writes content:stamp to KV.
import { parseArr, isoDet } from "./alerts.js";

const HDR = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" };
// v2 envelope + categories: also lets browser clients send If-None-Match and read ETag.
const HDR_ETAG = { ...HDR, "Access-Control-Allow-Headers": "Content-Type, If-None-Match", "Access-Control-Expose-Headers": "ETag" };
const TTL = 600;
const SITE = "https://grhappenings.com";
export const CONTENT_STAMP_KEY = "content:stamp";
export const PURGE_PATHS = ["/api/public/events", "/api/public/events?format=v2", "/api/public/categories"];

// Categories manifest served to the apps. Adding a category = add an entry here + its data file (no app store release).
export const CATEGORIES = [
  { slug: "concerts", label: "Concerts", shortLabel: "Concerts", icon: "music.note", order: 1, webPath: "/", enabled: true },
  { slug: "sports", label: "Sports", shortLabel: "Sports", icon: "sportscourt", order: 2, webPath: "/sports", enabled: true },
  { slug: "craft-shows", label: "Craft Shows", shortLabel: "Crafts", icon: "sparkles", order: 3, webPath: "/craft-shows", enabled: true },
  { slug: "seasonal", label: "Seasonal", shortLabel: "Seasonal", icon: "calendar", order: 4, webPath: "/seasonal", enabled: true },
];

// venues.js: one `"Name": "street, City, MI zip",` per line. Parsed without eval.
function parseVenues(src) {
  const out = {}, re = /^\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/;
  for (const line of src.split("\n")) { const m = re.exec(line); if (m) out[m[1].replace(/\\(.)/g, "$1")] = m[2].replace(/\\(.)/g, "$1"); }
  return out;
}
const cityOf = (venues, v) => { const m = /,\s*([^,]+?),\s*MI\b/.exec(venues[v] || ""); return m ? m[1].trim() : null; };

// America/Detroit UTC offset ("-05:00" / "-04:00") at a local date+time.
function offset(date, h, mi) {
  const guess = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h + 5, mi));
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(guess).map(x => [x.type, x.value]));
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  const off = Math.round((local - guess.getTime()) / 6e4), a = Math.abs(off);
  return (off < 0 ? "-" : "+") + String(Math.floor(a / 60)).padStart(2, "0") + ":" + String(a % 60).padStart(2, "0");
}
// "7:30 PM" -> start time; "Doors 7:00 PM, show 8:00 PM" -> show time; no clock time -> all-day (local midnight).
function iso(date, timeText) {
  const t = String(timeText || ""), m = /show\s+(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(t) || /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(t);
  const h = m ? (+m[1] % 12) + (/PM/i.test(m[3]) ? 12 : 0) : 0, mi = m ? +m[2] : 0;
  return { start: `${date}T${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}:00${offset(date, h, mi)}`, allDay: !m };
}
// Craft-show hours: "Fri 4–8 PM · Sat 9 AM–4 PM" -> first day's opening (4 PM); "11 AM–4 PM" -> 11 AM; "7:30 PM" -> 7:30 PM;
// empty or no clock time -> all-day. Minutes are optional in craft-show hours, unlike concert times.
function craftIso(date, hours) {
  const t = String(hours || "");
  if (/\d{1,2}:\d{2}\s*(AM|PM)/i.test(t)) return iso(date, t);
  const m = /(\d{1,2})\s*(AM|PM)?\s*(?:[–—-]\s*\d{1,2}(?::\d{2})?\s*(AM|PM))?/i.exec(t.replace(/[^\d:APMapm–—\s-]/g, " "));
  if (!m || (!m[2] && !m[3])) return { start: `${date}T00:00:00${offset(date, 0, 0)}`, allDay: true };
  const h12 = +m[1];
  let mer = m[2];
  if (!mer) { // "4–8 PM": opening shares the closing meridiem unless the range crosses noon/midnight ("11–4 PM", "10–2 PM").
    const endMer = m[3].toUpperCase();
    mer = h12 !== 12 && h12 > +(/\d{1,2}/.exec(t.slice(m.index + m[1].length).replace(/^\s*[–—-]\s*/, "")) || [h12])[0] ? (endMer === "PM" ? "AM" : "PM") : endMer;
  }
  const h = (h12 % 12) + (/PM/i.test(mer) ? 12 : 0);
  return { start: `${date}T${String(h).padStart(2, "0")}:00:00${offset(date, h, 0)}`, allDay: false };
}
async function hashId(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, "0")).join("");
}
async function sha256hex(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// craft-shows.js: `const CRAFT_SHOWS = [ { key: 'value', ... }, ... ]`, multi-line objects, single- or double-quoted strings.
// Small literal scanner (objects/arrays/strings/numbers/booleans/null, // and /* */ comments, trailing commas). Never evaluated as code.
export function parseCraftShows(src) {
  const text = String(src || ""), k = text.indexOf("const CRAFT_SHOWS");
  if (k < 0) return [];
  let i = text.indexOf("[", k);
  if (i < 0) return [];
  const err = () => { throw new Error("craft-shows.js: unexpected token at " + i); };
  const ws = () => {
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (text.startsWith("//", i)) { const n = text.indexOf("\n", i); i = n < 0 ? text.length : n + 1; continue; }
      if (text.startsWith("/*", i)) { const n = text.indexOf("*/", i + 2); if (n < 0) err(); i = n + 2; continue; }
      return;
    }
  };
  const str = () => {
    const q = text[i++]; let s = "";
    while (i < text.length && text[i] !== q) {
      let c = text[i++];
      if (c === "\\") {
        const e = text[i++];
        if (e === "n") c = "\n"; else if (e === "t") c = "\t"; else if (e === "r") c = "\r";
        else if (e === "u") { c = String.fromCharCode(parseInt(text.slice(i, i + 4), 16)); i += 4; }
        else if (e === "x") { c = String.fromCharCode(parseInt(text.slice(i, i + 2), 16)); i += 2; }
        else if (e === "\n") c = ""; else c = e;
      }
      s += c;
    }
    if (text[i] !== q) err();
    i++; return s;
  };
  const value = () => {
    ws();
    const c = text[i];
    if (c === "'" || c === '"') return str();
    if (c === "{") return obj();
    if (c === "[") return arr();
    const m = /^(true|false|null|-?\d+(?:\.\d+)?)/.exec(text.slice(i, i + 32));
    if (!m) err();
    i += m[1].length;
    return m[1] === "true" ? true : m[1] === "false" ? false : m[1] === "null" ? null : Number(m[1]);
  };
  const key = () => {
    ws();
    if (text[i] === "'" || text[i] === '"') return str();
    const m = /^[A-Za-z_$][\w$]*/.exec(text.slice(i, i + 64));
    if (!m) err();
    i += m[0].length; return m[0];
  };
  const obj = () => {
    const o = {}; i++; ws();
    while (text[i] !== "}") {
      const kk = key(); ws(); if (text[i] !== ":") err(); i++;
      o[kk] = value(); ws();
      if (text[i] === ",") { i++; ws(); } else if (text[i] !== "}") err();
    }
    i++; return o;
  };
  const arr = () => {
    const a = []; i++; ws();
    while (text[i] !== "]") {
      a.push(value()); ws();
      if (text[i] === ",") { i++; ws(); } else if (text[i] !== "]") err();
    }
    i++; return a;
  };
  const out = arr();
  return out.filter(x => x && typeof x === "object" && !Array.isArray(x));
}

export async function buildEvents(src, now = new Date()) {
  const today = isoDet(now), venues = parseVenues(src.venues || ""), out = [];
  for (const e of parseArr(src.concerts || "", "CONCERTS")) {
    if (!e.date || e.date < today) continue;
    const t = iso(e.date, e.time);
    out.push({ kind: "concert", corridor: "concerts", title: e.artist, ...t, venue: e.venue, city: cityOf(venues, e.venue), url: e.affiliate || e.link || null, category: e.genre || "Concert", timeText: e.time || null });
  }
  for (const g of parseArr(src.sports || "", "GAMES")) {
    if (!g.date || g.date < today) continue;
    const t = iso(g.date, g.time);
    out.push({ kind: "sports", corridor: "sports", title: `${g.team} vs. ${g.opponent}`, ...t, venue: g.venue, city: cityOf(venues, g.venue), url: g.link || null, category: "Sports", timeText: g.time || null });
  }
  for (const z of parseArr(src.seasonal || "", "SEASONAL")) {
    if (!z.sort || (z.end || z.sort) < today) continue;
    const ev = { kind: "seasonal", corridor: "seasonal", title: z.name, start: iso(z.sort, "").start, allDay: true, venue: z.location, city: cityOf(venues, z.location), url: z.link || null, category: "Seasonal", timeText: z.when || null };
    if (z.end && z.end !== z.sort) ev.end = iso(z.end, "").start.replace("T00:00:00", "T23:59:59");
    out.push(ev);
  }
  for (const c of src.craftShows ? parseCraftShows(src.craftShows) : []) {
    if (!c.date || (c.end || c.date) < today) continue;
    const t = craftIso(c.date, c.hours);
    const ev = { kind: "craft-shows", corridor: "craft-shows", title: c.name, ...t, venue: c.venue, city: c.town || cityOf(venues, c.venue), url: c.link || null, category: c.type || "Craft Show", timeText: c.hours || c.dates || null };
    if (c.end && c.end !== c.date) ev.end = `${c.end}T23:59:59${offset(c.end, 23, 59)}`;
    const price = c.price || c.admission || null;
    if (price) ev.priceText = price;
    out.push(ev);
  }
  for (const e of out) { e.id = await hashId([e.kind, e.title, e.start, e.venue].join("|")); delete e.kind; }
  out.sort((a, b) => a.start.slice(0, 10) < b.start.slice(0, 10) ? -1 : a.start.slice(0, 10) > b.start.slice(0, 10) ? 1 : a.start < b.start ? -1 : a.start > b.start ? 1 : a.title < b.title ? -1 : 1);
  return out.map(({ id, corridor, title, start, end, allDay, venue, city, url, category, timeText, priceText }) => ({ id, corridor, title, start, ...(end ? { end } : {}), allDay, venue, city, url, category, timeText, ...(priceText ? { priceText } : {}) }));
}

// ---- content stamp (KV content:stamp, written by the publish webhook) ----
async function kvStamp(env) {
  if (!env || !env.KV || typeof env.KV.get !== "function") return null;
  try {
    const raw = await env.KV.get(CONTENT_STAMP_KEY);
    if (!raw) return null;
    let v = null; try { v = JSON.parse(raw); } catch { v = null; }
    if (v && typeof v === "object" && v.stamp) return { stamp: String(v.stamp), updated_at: v.published_at || v.updated_at || null };
    if (typeof raw === "string" && !v) return { stamp: raw.trim(), updated_at: null };
  } catch {}
  return null;
}
// Fallback when KV has no stamp: a content hash, identical on every edge PoP for the same data.
async function stampFor(env, events) {
  const kv = await kvStamp(env);
  if (kv && kv.stamp) return { stamp: kv.stamp, updated_at: kv.updated_at || null };
  return { stamp: "c" + (await sha256hex(JSON.stringify(events))).slice(0, 16), updated_at: null };
}
const etagMatches = (header, etag) => !!header && header.split(",").map(s => s.trim().replace(/^W\//, "")).some(s => s === etag || s === "*");

async function loadSources(env) {
  const base = env.SITE_URL, get = async f => { const r = await fetch(base + f, { cf: { cacheTtl: 60 } }); if (!r.ok) throw new Error(f + " " + r.status); return r.text(); };
  const [concerts, sports, seasonal, craftShows, venues] = await Promise.all(["concerts.js", "sports.js", "seasonal.js", "craft-shows.js", "venues.js"].map(get));
  return { concerts, sports, seasonal, craftShows, venues };
}

const cacheKey = (origin, p) => new Request(origin + p, { method: "GET" });
const jsonRes = (body, stamp) => new Response(body, { headers: { ...HDR_ETAG, "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${TTL}`, "X-Content-Type-Options": "nosniff", ...(stamp ? { ETag: `"${stamp}"` } : {}) } });

// Builds the three public bodies fresh from the site data files.
async function buildAll(env, now) {
  const events = await buildEvents(await loadSources(env), now);
  const { stamp, updated_at } = await stampFor(env, events);
  const categories = CATEGORIES.map(c => ({ ...c }));
  return {
    stamp,
    "/api/public/events": JSON.stringify(events),
    "/api/public/events?format=v2": JSON.stringify({ version: 1, stamp, updated_at, categories, events }),
    "/api/public/categories": JSON.stringify({ version: 1, stamp, updated_at, categories }),
  };
}

async function servePublic(req, env, p, withEtag) {
  const H = withEtag ? HDR_ETAG : HDR;
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
  if (req.method !== "GET" && req.method !== "HEAD") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...H, Allow: "GET, OPTIONS", "Content-Type": "application/json" } });
  const cache = caches.default, origin = new URL(req.url).origin, key = cacheKey(origin, p);
  let res = await cache.match(key);
  // A publish webhook writes content:stamp; a cached copy built under an older stamp (another PoP) is rebuilt.
  if (res && withEtag) {
    const kv = await kvStamp(env);
    if (kv && kv.stamp && res.headers.get("ETag") !== `"${kv.stamp}"`) res = null;
  }
  if (!res) {
    let all;
    try { all = await buildAll(env); }
    catch (e) {
      return new Response(JSON.stringify({ error: "Events temporarily unavailable" }), { status: 502, headers: { ...H, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    // legacy array: keep the old header set exactly (no ETag); v2 + categories carry ETag.
    res = p === "/api/public/events"
      ? new Response(all[p], { headers: { ...HDR, "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${TTL}`, "X-Content-Type-Options": "nosniff" } })
      : jsonRes(all[p], all.stamp);
    await cache.put(key, res.clone());
  }
  if (withEtag) {
    const etag = res.headers.get("ETag");
    if (etag && etagMatches(req.headers.get("If-None-Match"), etag)) {
      const h = new Headers(res.headers); return new Response(null, { status: 304, headers: h });
    }
  }
  res = new Response(res.body, res); res.headers.set("Cache-Control", `public, max-age=${TTL}`); // cache hits come back with the zone browser TTL; restore ours
  return req.method === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res;
}

export async function publicEvents(req, env) {
  const v2 = new URL(req.url).searchParams.get("format") === "v2";
  return servePublic(req, env, v2 ? "/api/public/events?format=v2" : "/api/public/events", v2);
}
export async function publicCategories(req, env) {
  return servePublic(req, env, "/api/public/categories", true);
}

// ---- publish webhook: POST /api/internal/content-published ----
const REPLAY_WINDOW = 300;
const reply = (body, status) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
function hexBytes(hex) {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function contentPublished(req, env, now = Date.now()) {
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const secret = env && env.PUBLISH_WEBHOOK_SECRET;
  if (!secret) return reply({ error: "Webhook not configured" }, 503);
  const ts = req.headers.get("X-GRH-Timestamp") || "", sig = req.headers.get("X-GRH-Signature") || "";
  if (!/^\d{1,12}$/.test(ts) || !sig) return reply({ error: "Unauthorized" }, 401);
  if (Math.abs(Math.floor(now / 1000) - Number(ts)) > REPLAY_WINDOW) return reply({ error: "Unauthorized" }, 401);
  const m = /^sha256=([0-9a-f]{64})$/i.exec(sig.trim());
  const sigBytes = m && hexBytes(m[1]);
  if (!sigBytes) return reply({ error: "Unauthorized" }, 401);
  const raw = await req.text();
  if (raw.length > 65536) return reply({ error: "Payload too large" }, 413);
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("HMAC", k, sigBytes, new TextEncoder().encode(ts + "." + raw));
  if (!ok) return reply({ error: "Unauthorized" }, 401);
  let payload = null; try { payload = JSON.parse(raw); } catch { payload = null; }
  if (!payload || typeof payload !== "object" || payload.event !== "grh.content.published") return reply({ error: "Bad payload" }, 400);

  const origin = new URL(req.url).origin || SITE;
  const cache = caches.default;
  for (const p of PURGE_PATHS) await cache.delete(cacheKey(origin, p));

  let all;
  try { all = await buildAll(env); } catch (e) { return reply({ error: "Published, but feeds could not be rebuilt", purged: PURGE_PATHS }, 502); }
  const stamp = typeof payload.stamp === "string" && /^[A-Za-z0-9._:-]{1,64}$/.test(payload.stamp) ? payload.stamp : all.stamp;
  const published_at = typeof payload.published_at === "string" ? payload.published_at.slice(0, 40) : new Date(now).toISOString();
  if (env.KV && typeof env.KV.put === "function") {
    await env.KV.put(CONTENT_STAMP_KEY, JSON.stringify({ stamp, commit: typeof payload.commit === "string" ? payload.commit.slice(0, 64) : null, published_at }));
  }
  // Rebuild bodies with the new stamp so the warmed copies carry ETag "<stamp>".
  const events = JSON.parse(all["/api/public/events"]);
  const categories = CATEGORIES.map(c => ({ ...c }));
  const bodies = {
    "/api/public/events": all["/api/public/events"],
    "/api/public/events?format=v2": JSON.stringify({ version: 1, stamp, updated_at: published_at, categories, events }),
    "/api/public/categories": JSON.stringify({ version: 1, stamp, updated_at: published_at, categories }),
  };
  for (const p of PURGE_PATHS) {
    const res = p === "/api/public/events"
      ? new Response(bodies[p], { headers: { ...HDR, "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${TTL}`, "X-Content-Type-Options": "nosniff" } })
      : jsonRes(bodies[p], stamp);
    await cache.put(cacheKey(origin, p), res);
  }
  return reply({ ok: true, purged: PURGE_PATHS, warmed: true, stamp }, 200);
}
