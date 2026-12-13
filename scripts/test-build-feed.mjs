// Tests for scripts/build-feed.mjs and the committed feed.json / feed.xml. No npm packages.
// Run from repo root: node scripts/test-build-feed.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { buildFeed, weekWindow, eventId, collectCandidates, rssXml, EVENT_FIELDS, FEED_FIELDS } from "./build-feed.mjs";

const require = createRequire(import.meta.url);
const { ROOT } = require("./load-data.js");

const today = "2026-12-04"; // Friday
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("ok -", name); };
const gen = { iso: "2026-12-04T06:00:00-05:00", rfc822: "Fri, 04 Dec 2026 06:00:00 -0500" };

// ---- Deterministic fixture (no network, no files outside the repo) ----
const data = {
  TEAMS: [{ name: "Grand Rapids Griffins", sport: "Hockey" }],
  CONCERTS: [
    { artist: "Fixture Band", date: "2026-12-04", time: "8:00 PM", venue: "Fixture Hall", genre: "Rock", link: "https://example.com/fixture-band" },
    { artist: "Twin Show", date: "2026-12-05", time: "2:00 PM", venue: "Fixture Hall", genre: "Theater", link: "https://example.com/twin" },
    { artist: "Twin Show", date: "2026-12-05", time: "7:30 PM", venue: "Fixture Hall", genre: "Theater", link: "https://example.com/twin" },
    { artist: "Changed Act", date: "2026-12-05", time: "7:00 PM", venue: "Fixture Hall", genre: "Rock", link: "https://example.com/changed" },
    { artist: "Banned Source", date: "2026-12-05", time: "7:00 PM", venue: "Fixture Hall", genre: "Rock", link: "https://www.bandsintown.com/e/1" },
    { artist: "Next Week Act", date: "2026-12-12", time: "7:00 PM", venue: "Fixture Hall", genre: "Rock", link: "https://example.com/later" },
    { artist: "Yesterday Act", date: "2026-12-03", time: "7:00 PM", venue: "Fixture Hall", genre: "Rock", link: "https://example.com/past" },
  ],
  GAMES: [
    { team: "Grand Rapids Griffins", opponent: "Milwaukee Admirals", date: "2026-12-06", time: "5:00 PM", venue: "Van Andel Arena", link: "https://example.com/game" },
  ],
  SEASONAL: [
    { name: "Fixture Market", sort: "2026-11-18", end: "2026-12-24", location: "Fixture Plaza", type: "Holiday Market", when: "Nov 18–Dec 24 · Wed–Sun", link: "https://example.com/market" },
    { name: "Over Market", sort: "2026-11-01", end: "2026-11-30", location: "Fixture Plaza", type: "Market", when: "Nov", link: "https://example.com/over" },
  ],
};

// Report in the shape check-listings.mjs writes: one row per candidate, matched on corridor/date/title/venue/link.
function reportFor(day, overrides = {}) {
  const win = { start: "2000-01-01", end: "2099-12-31" };
  const rows = collectCandidates(data, win).map((c) => ({
    corridor: c.corridor, date: c.matchDate, title: c.matchTitle, venue: c.matchVenue, link: c.matchLink, end: c.end,
    status: overrides[c.title] || "ok",
  }));
  return { meta: { today: day }, listings: rows };
}
const report = reportFor(today, { "Changed Act": "changed" });

t("week window is today through Sunday", () => {
  assert.deepEqual(weekWindow("2026-12-04"), { start: "2026-12-04", end: "2026-12-06" });
  assert.deepEqual(weekWindow("2026-12-06"), { start: "2026-12-06", end: "2026-12-06" });
  assert.deepEqual(weekWindow("2026-11-30"), { start: "2026-11-30", end: "2026-12-06" });
});

t("event id is corridor|date|venue|title", () => {
  assert.equal(eventId("concerts", "2026-12-04", "DeVos Performance Hall", "GR Symphony Holiday Pops"),
    "concerts|2026-12-04|DeVos Performance Hall|GR Symphony Holiday Pops");
});

t("no report, or a stale report, fails closed (status unchecked, zero events)", () => {
  const none = buildFeed({ today, data, report: null, commit: "testsha", generated: gen });
  assert.equal(none.feed.status, "unchecked");
  assert.equal(none.feed.events.length, 0);
  const stale = buildFeed({ today, data, report: reportFor("2026-12-01"), commit: "testsha", generated: gen });
  assert.equal(stale.feed.status, "unchecked");
  assert.equal(stale.feed.events.length, 0);
});

const out = buildFeed({ today, data, report, commit: "testsha", generated: gen });
const titles = out.feed.events.map((e) => e.title);

t("checked feed keeps only verified ok rows in the window", () => {
  assert.equal(out.feed.status, "checked");
  assert.deepEqual(titles.slice().sort(), [
    "Fixture Band", "Fixture Market", "Grand Rapids Griffins vs Milwaukee Admirals", "Twin Show", "Twin Show",
  ]);
  assert.ok(out.feed.events.every((e) => e.status === "verified"));
  assert.equal(titles.includes("Changed Act"), false, "changed rows are held out");
  assert.equal(titles.includes("Banned Source"), false, "bandsintown source is never published");
  assert.equal(titles.includes("Next Week Act"), false);
  assert.equal(titles.includes("Yesterday Act"), false);
  assert.equal(titles.includes("Over Market"), false);
});

t("same venue/date/title shows get a time-suffixed unique id", () => {
  const twins = out.feed.events.filter((e) => e.title === "Twin Show");
  assert.equal(twins.length, 2);
  assert.notEqual(twins[0].id, twins[1].id);
  assert.ok(twins.every((e) => /\|(2:00 PM|7:30 PM)$/.test(e.id)));
});

t("no invented fields, no affiliate / bandsintown / songkick", () => {
  for (const k of Object.keys(out.feed)) assert.ok(FEED_FIELDS.has(k), "unexpected feed field " + k);
  for (const ev of out.feed.events) for (const k of Object.keys(ev)) assert.ok(EVENT_FIELDS.has(k), "unexpected event field " + k);
  assert.equal(/bandsintown|songkick|affiliate/i.test(JSON.stringify(out.feed)), false);
  assert.equal(out.feed.home, "https://grhappenings.com/");
});

t("events are sorted by date", () => {
  for (let i = 1; i < out.feed.events.length; i++) assert.ok(out.feed.events[i].date >= out.feed.events[i - 1].date);
});

t("card urls use the canonical ?event=<id> deep-link format", () => {
  for (const ev of out.feed.events) {
    const u = new URL(ev.url);
    assert.equal(u.origin, "https://grhappenings.com");
    assert.ok(u.searchParams.get("event"), "missing ?event= on " + ev.url);
    assert.equal(u.hash, "");
    const page = { concerts: "/", sports: "/sports", seasonal: "/seasonal" }[ev.corridor];
    assert.equal(u.pathname, page);
    const prefix = { concerts: "show-", sports: "game-", seasonal: "ev-" }[ev.corridor];
    assert.ok(u.searchParams.get("event").startsWith(prefix), ev.url);
  }
});

// ---- CLI + artifacts ----
function checkXml(xml, label) {
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<rss version="2.0" xmlns:atom="http:\/\/www.w3.org\/2005\/Atom">/);
  assert.match(xml, /<atom:link rel="self" type="application\/rss\+xml" href="https:\/\/grhappenings.com\/feed.xml"\/>/);
  assert.match(xml, /Always confirm details with the venue/);
  assert.equal((xml.match(/<item>/g) || []).length, 1);
  assert.equal((xml.match(/<!\[CDATA\[/g) || []).length, (xml.match(/\]\]>/g) || []).length);
  assert.match(xml, /<\/rss>\s*$/);
  const tmp = path.join(os.tmpdir(), "grh-xmlcheck-" + process.pid + ".xml");
  fs.writeFileSync(tmp, xml);
  try { execFileSync("xmllint", ["--noout", tmp], { stdio: "pipe" }); }
  catch (err) { if (err.code !== "ENOENT") throw new Error(label + " is not well-formed XML: " + err.stderr); }
}

t("rssXml output is well-formed RSS 2.0 with one digest item", () => {
  checkXml(rssXml(out.feed, gen), "rssXml");
  assert.match(rssXml(out.feed, gen), /grhappenings-this-week-2026-12-04/);
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grh-feed-"));
const reportPath = path.join(dir, "report.json");
const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "build-feed.mjs");

t("CLI writes parseable feed.json + well-formed feed.xml from a same-day report (real site data)", () => {
  // Real site data, synthetic all-ok report keyed to the real candidates for today.
  const { loadData } = require("./load-data.js");
  const real = loadData();
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Detroit" });
  const rows = collectCandidates(real, { start: day, end: "2099-12-31" }).map((c) => ({
    corridor: c.corridor, date: c.matchDate, title: c.matchTitle, venue: c.matchVenue, link: c.matchLink, end: c.end, status: "ok",
  }));
  fs.writeFileSync(reportPath, JSON.stringify({ meta: { today: day }, listings: rows }));
  execFileSync(process.execPath, [script, "--today", day, "--report", reportPath, "--out-dir", dir, "--commit", "testsha"], { cwd: ROOT, stdio: "pipe" });
  const json = JSON.parse(fs.readFileSync(path.join(dir, "feed.json"), "utf8"));
  assert.equal(json.status, "checked");
  assert.equal(json.week_start, day);
  assert.equal(json.commit, "testsha");
  for (const ev of json.events) assert.match(ev.url, /^https:\/\/grhappenings\.com\/(sports|seasonal)?\?event=/);
  checkXml(fs.readFileSync(path.join(dir, "feed.xml"), "utf8"), "CLI feed.xml");
});

t("committed feed.json: valid, checked, non-empty, valid URLs, matches feed.xml", () => {
  const raw = fs.readFileSync(path.join(ROOT, "feed.json"), "utf8");
  const json = JSON.parse(raw);
  assert.equal(json.status, "checked");
  assert.ok(json.events.length > 0, "committed feed has no events");
  assert.match(json.week_start, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(json.week_end >= json.week_start);
  for (const k of Object.keys(json)) assert.ok(FEED_FIELDS.has(k), "unexpected feed field " + k);
  for (const ev of json.events) {
    for (const k of Object.keys(ev)) assert.ok(EVENT_FIELDS.has(k), "unexpected event field " + k);
    assert.equal(ev.status, "verified");
    assert.match(ev.url, /^https:\/\/grhappenings\.com\/(sports|seasonal)?\?event=/);
    assert.match(ev.source, /^https:\/\//);
    assert.equal(/bandsintown|songkick/i.test(ev.source), false);
  }
  assert.equal(new Set(json.events.map((e) => e.id)).size, json.events.length, "duplicate event ids");
  const xml = fs.readFileSync(path.join(ROOT, "feed.xml"), "utf8");
  checkXml(xml, "committed feed.xml");
  for (const ev of json.events) assert.ok(xml.includes(ev.url.replace(/&/g, "&amp;")), "feed.xml missing " + ev.url);
  assert.ok(xml.includes("grhappenings-this-week-" + json.week_start));
});

t("_headers serves the feeds with the right MIME types and a short cache", () => {
  const h = fs.readFileSync(path.join(ROOT, "_headers"), "utf8");
  assert.match(h, /\/feed\.json\n(?:\s+.*\n)*?\s+Content-Type: application\/json; charset=utf-8/);
  assert.match(h, /\/feed\.xml\n(?:\s+.*\n)*?\s+Content-Type: application\/rss\+xml; charset=utf-8/);
  assert.match(h, /Cache-Control: public, max-age=300, must-revalidate/);
});

console.log("\n" + pass + " passed");
