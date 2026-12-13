#!/usr/bin/env node
/**
 * Build feed.json and feed.xml from concerts.js / sports.js / seasonal.js.
 * Production feed (Bill approved 2026-12-13). Run it after the same-day listing check.
 *
 * Usage:
 *   node scripts/build-feed.mjs
 *   node scripts/build-feed.mjs --today 2026-12-04 --report path/to/report.json --out-dir .
 *
 * No new dependencies. Never sends email. Never writes concerts.js / sports.js / seasonal.js.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { loadData, ROOT } = require("./load-data.js");
const GRICS = require("../ics.js");

const ZONE = "America/Detroit";
const HOME = "https://grhappenings.com/";
const BLOCKED_HOSTS = /(^|\.)bandsintown\.com$|(^|\.)songkick\.com$/i;
const FEED_TITLE = "Grand Rapids Happenings — this week";

const EVENT_FIELDS = new Set([
  "id", "corridor", "title", "venue", "date", "time", "genre", "url", "source", "status",
  "end", "when",
]);
const FEED_FIELDS = new Set([
  "title", "home", "timezone", "week_start", "week_end", "generated", "commit", "status", "events",
]);

export { EVENT_FIELDS, FEED_FIELDS, weekWindow, eventId, buildFeed, collectCandidates, rssXml, cardUrl };

function parseArgs(argv) {
  const out = { today: null, report: null, outDir: ROOT, commit: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--today") out.today = next();
    else if (a === "--report") out.report = next();
    else if (a === "--out-dir") out.outDir = path.resolve(next());
    else if (a === "--commit") out.commit = next();
    else if (a === "--help" || a === "-h") out.help = true;
    else throw new Error("Unknown flag: " + a);
  }
  return out;
}

function todayET(d = new Date()) {
  return d.toLocaleDateString("en-CA", { timeZone: ZONE });
}

function addDays(ymd, n) {
  const t = new Date(ymd + "T12:00:00");
  t.setDate(t.getDate() + n);
  return t.toLocaleDateString("en-CA");
}

function weekWindow(today) {
  // Match the site's This Week end (Sunday), but start at today so past days stay out.
  const dow = new Date(today + "T12:00:00").getDay(); // Sun=0
  const sunday = addDays(today, (7 - dow) % 7);
  return { start: today, end: sunday };
}

function nowParts(d = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
    weekday: "short",
  });
  const map = {};
  for (const p of fmt.formatToParts(d)) map[p.type] = p.value;
  const offset = (map.timeZoneName || "GMT-05:00").replace(/^GMT/, "") || "-05:00";
  const iso = `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}:${map.second}${offset}`;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const rfc822 = `${map.weekday}, ${map.day} ${months[+map.month - 1]} ${map.year} ${map.hour}:${map.minute}:${map.second} ${offset.replace(":", "")}`;
  return { iso, rfc822, offset };
}

function gitShort(cwd) {
  try {
    return execSync("git rev-parse --short HEAD", { cwd, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function blockedSource(url) {
  try {
    const host = new URL(url).hostname;
    return BLOCKED_HOSTS.test(host);
  } catch {
    return true;
  }
}

function eventId(corridor, date, venue, title, time) {
  const base = [corridor, date, venue, title].join("|");
  return time ? base + "|" + time : base;
}

function assignEventIds(events) {
  const counts = new Map();
  for (const ev of events) {
    const k = [ev.corridor, ev.date, ev.venue, ev.title].join("|");
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  for (const ev of events) {
    const k = [ev.corridor, ev.date, ev.venue, ev.title].join("|");
    ev.id = counts.get(k) > 1 ? eventId(ev.corridor, ev.date, ev.venue, ev.title, ev.time) : eventId(ev.corridor, ev.date, ev.venue, ev.title);
  }
  return events;
}

function timeSortKey(time) {
  const m = /(\d{1,2}):?(\d{2})?\s*([AP]M)/i.exec(time || "");
  if (!m) return "99:99";
  let h = +m[1] % 12;
  if (/p/i.test(m[3])) h += 12;
  return String(h).padStart(2, "0") + ":" + String(+(m[2] || 0)).padStart(2, "0");
}

function sportOf(teams, name) {
  return (teams.find((t) => t.name === name) || {}).sport || "Sports";
}

function hasVs(s) {
  return /^(vs\.|semifinal|championship|third-place|consolation)/i.test(s) || /\bvs\.\s/i.test(s);
}

function gameTitleForCard(g) {
  // Must match sports-app.js so #game-… hashes stay correct.
  return hasVs(g.opponent) ? `${g.team} — ${g.opponent}` : `${g.team} vs. ${g.opponent}`;
}

function gameTitleForFeed(g) {
  return hasVs(g.opponent) ? `${g.team} ${g.opponent}` : `${g.team} vs ${g.opponent}`;
}

// Canonical direct link, same format as the site's Share button: clean page URL + ?event=<card id>.
function cardUrl(corridor, cardId) {
  const page = corridor === "sports" ? "sports" : corridor === "seasonal" ? "seasonal" : "";
  return `${HOME}${page}?event=${encodeURIComponent(cardId)}`;
}

function matchKey(corridor, date, title, venue, link) {
  return [corridor, date || "", title || "", venue || "", link || ""].join("\n");
}

function loadReport(reportPath) {
  if (!reportPath) return null;
  const raw = fs.readFileSync(reportPath, "utf8");
  return JSON.parse(raw);
}

function indexReport(report) {
  const map = new Map();
  if (!report || !Array.isArray(report.listings)) return map;
  for (const row of report.listings) {
    map.set(matchKey(row.corridor, row.date, row.title, row.venue, row.link), row);
  }
  return map;
}

function lookupStatus(index, corridor, date, title, venue, link) {
  const row = index.get(matchKey(corridor, date, title, venue, link));
  return row ? row.status : null;
}

function pickFields(obj, allowed) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!allowed.has(k)) continue;
    if (v == null || v === "") continue;
    out[k] = v;
  }
  return out;
}

function collectCandidates(data, window) {
  const { CONCERTS, GAMES, SEASONAL, TEAMS } = data;
  const { start, end } = window;
  const out = [];

  GRICS.disambiguate(CONCERTS);
  for (const c of CONCERTS) {
    if (!c.date || c.date < start || c.date > end) continue;
    if (blockedSource(c.link)) continue;
    const title = c.artist;
    const cardId = "show-" + GRICS.id(c);
    out.push({
      corridor: "concerts",
      title,
      venue: c.venue,
      date: c.date,
      time: c.time || "",
      genre: c.genre || "",
      source: c.link,
      url: cardUrl("concerts", cardId),
      matchTitle: title,
      matchVenue: c.venue,
      matchDate: c.date,
      matchLink: c.link,
    });
  }

  for (const g of GAMES || []) {
    if (!g.date || g.date < start || g.date > end) continue;
    if (blockedSource(g.link)) continue;
    const ev = {
      artist: gameTitleForCard(g),
      venue: g.venue,
      date: g.date,
      time: g.time,
      genre: sportOf(TEAMS || [], g.team),
      link: g.link,
      added: g.added,
    };
    const cardId = "game-" + GRICS.id(ev);
    out.push({
      corridor: "sports",
      title: gameTitleForFeed(g),
      venue: g.venue,
      date: g.date,
      time: g.time || "",
      genre: ev.genre,
      source: g.link,
      url: cardUrl("sports", cardId),
      matchTitle: gameTitleForFeed(g),
      matchVenue: g.venue,
      matchDate: g.date,
      matchLink: g.link,
    });
  }

  for (const e of SEASONAL || []) {
    const evStart = e.sort;
    const evEnd = e.end || e.sort;
    if (!evStart || evStart > end || evEnd < start) continue;
    if (blockedSource(e.link)) continue;
    const cardId = "ev-" + GRICS.slug(e.sort + "-" + e.name);
    out.push({
      corridor: "seasonal",
      title: e.name,
      venue: e.location,
      date: evStart,
      time: "",
      genre: e.type || "",
      source: e.link,
      url: cardUrl("seasonal", cardId),
      end: evEnd,
      when: e.when || "",
      matchTitle: e.name,
      matchVenue: e.location,
      matchDate: evStart,
      matchLink: e.link,
    });
  }

  return out;
}

function buildFeed({ today, data, report, commit, generated } = {}) {
  const day = today || todayET();
  const window = weekWindow(day);
  const generatedAt = generated || nowParts();
  const sha = commit || "unknown";
  const reportToday = report && report.meta && report.meta.today === day;
  const feedStatus = reportToday ? "checked" : "unchecked";
  const index = reportToday ? indexReport(report) : new Map();

  const candidates = collectCandidates(data, window);
  const skipped = { no_report: 0, not_ok: 0, missing: 0 };
  const events = [];

  for (const c of candidates) {
    let status = "unchecked";
    if (feedStatus === "checked") {
      const rowStatus = lookupStatus(index, c.corridor, c.matchDate, c.matchTitle, c.matchVenue, c.matchLink);
      if (!rowStatus) {
        skipped.missing += 1;
        continue;
      }
      if (rowStatus !== "ok") {
        skipped.not_ok += 1;
        continue;
      }
      status = "verified";
    } else {
      skipped.no_report += 1;
      // Fail closed: do not publish unverified rows when the morning check is missing or stale.
      continue;
    }
    const ev = pickFields({
      corridor: c.corridor,
      title: c.title,
      venue: c.venue,
      date: c.date,
      time: c.time,
      genre: c.genre,
      url: c.url,
      source: c.source,
      status,
      end: c.end,
      when: c.when,
    }, EVENT_FIELDS);
    events.push(ev);
  }

  assignEventIds(events);
  events.sort((a, b) =>
    a.date.localeCompare(b.date)
    || timeSortKey(a.time).localeCompare(timeSortKey(b.time))
    || a.title.localeCompare(b.title)
  );

  const feed = pickFields({
    title: FEED_TITLE,
    home: HOME,
    timezone: ZONE,
    week_start: window.start,
    week_end: window.end,
    generated: generatedAt.iso,
    commit: sha,
    status: feedStatus,
    events,
  }, FEED_FIELDS);

  return { feed, window, skipped, candidates: candidates.length, generatedAt };
}

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatRangeLabel(start, end) {
  const a = new Date(start + "T12:00:00");
  const b = new Date(end + "T12:00:00");
  const left = a.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const right = b.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return `${left} – ${right}`;
}

function formatWhen(ev) {
  if (ev.corridor === "seasonal" && ev.when) return ev.when;
  const d = new Date(ev.date + "T12:00:00");
  const day = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return ev.time ? `${day}, ${ev.time}` : day;
}

function rssXml(feed, generatedAt) {
  const itemTitle = `This week in Grand Rapids (${formatRangeLabel(feed.week_start, feed.week_end)})`;
  const guid = `grhappenings-this-week-${feed.week_start}`;
  const items = feed.events.map((ev) => {
    const when = formatWhen(ev);
    return `<li><a href="${xmlEscape(ev.url)}">${xmlEscape(ev.title)}</a> · ${xmlEscape(ev.venue)} · ${xmlEscape(when)}</li>`;
  }).join("");
  const html = feed.events.length
    ? `<p>Here's what's on in Grand Rapids this week.</p><ul>${items}</ul><p>Always confirm details with the venue.</p>`
    : `<p>No verified listings in this window yet.</p><p>Always confirm details with the venue.</p>`;

  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n`
    + `<channel>\n`
    + `  <title>${xmlEscape(FEED_TITLE)}</title>\n`
    + `  <link>${xmlEscape(HOME)}</link>\n`
    + `  <description>Verified this-week listings from Grand Rapids Happenings. Always confirm details with the venue.</description>\n`
    + `  <language>en-us</language>\n`
    + `  <ttl>60</ttl>\n`
    + `  <lastBuildDate>${xmlEscape(generatedAt.rfc822)}</lastBuildDate>\n`
    + `  <atom:link rel="self" type="application/rss+xml" href="${xmlEscape(HOME + "feed.xml")}"/>\n`
    + `  <item>\n`
    + `    <title>${xmlEscape(itemTitle)}</title>\n`
    + `    <link>${xmlEscape(HOME)}</link>\n`
    + `    <guid isPermaLink="false">${xmlEscape(guid)}</guid>\n`
    + `    <pubDate>${xmlEscape(generatedAt.rfc822)}</pubDate>\n`
    + `    <description><![CDATA[${html}]]></description>\n`
    + `  </item>\n`
    + `</channel>\n`
    + `</rss>\n`;
}

function defaultReportPath() {
  const p = path.join("/workspace/grh-neon/listing-check", todayET() + "-report.json");
  return fs.existsSync(p) ? p : null;
}

function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log("Usage: node scripts/build-feed.mjs [--today YYYY-MM-DD] [--report report.json] [--out-dir DIR] [--commit SHA]");
    process.exit(0);
  }
  const today = args.today || todayET();
  const reportPath = args.report || defaultReportPath();
  const report = reportPath ? loadReport(reportPath) : null;
  const data = loadData();
  const commit = args.commit || gitShort(ROOT);
  const { feed, window, skipped, candidates, generatedAt } = buildFeed({ today, data, report, commit });

  fs.mkdirSync(args.outDir, { recursive: true });
  const jsonPath = path.join(args.outDir, "feed.json");
  const xmlPath = path.join(args.outDir, "feed.xml");
  fs.writeFileSync(jsonPath, JSON.stringify(feed, null, 2) + "\n");
  fs.writeFileSync(xmlPath, rssXml(feed, generatedAt));

  console.log(JSON.stringify({
    ok: true,
    today,
    week_start: window.start,
    week_end: window.end,
    commit,
    feed_status: feed.status,
    report: reportPath || null,
    candidates,
    included: feed.events.length,
    skipped,
    json: jsonPath,
    xml: xmlPath,
  }, null, 2));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
