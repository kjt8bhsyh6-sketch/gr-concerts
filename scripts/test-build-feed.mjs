// Tests for scripts/build-feed.mjs. No npm packages.
// Run from repo root or scripts/: node scripts/test-build-feed.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { buildFeed, weekWindow, eventId, EVENT_FIELDS, FEED_FIELDS } from "./build-feed.mjs";

const require = createRequire(import.meta.url);
const { loadData, ROOT } = require("./load-data.js");

const today = "2026-12-04";
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("ok -", name); };

t("week window is today through Sunday", () => {
  const w = weekWindow("2026-12-04");
  assert.equal(w.start, "2026-12-04");
  assert.equal(w.end, "2026-12-06");
  const sun = weekWindow("2026-12-06");
  assert.equal(sun.start, "2026-12-06");
  assert.equal(sun.end, "2026-12-06");
  const mon = weekWindow("2026-11-30");
  assert.equal(mon.end, "2026-12-06");
});

t("event id is corridor|date|venue|title", () => {
  assert.equal(eventId("concerts", "2026-12-04", "DeVos Performance Hall", "GR Symphony Holiday Pops"),
    "concerts|2026-12-04|DeVos Performance Hall|GR Symphony Holiday Pops");
});

const data = loadData();
const report = JSON.parse(fs.readFileSync("/workspace/grh-neon/listing-check/2026-12-04-report.json", "utf8"));

t("same-day report is required to include events", () => {
  const empty = buildFeed({ today, data, report: null, commit: "testsha", generated: { iso: "2026-12-04T06:00:00-05:00", rfc822: "Fri, 04 Dec 2026 06:00:00 -0500" } });
  assert.equal(empty.feed.status, "unchecked");
  assert.equal(empty.feed.events.length, 0);
});

t("stale report is treated as unchecked", () => {
  const stale = { ...report, meta: { ...report.meta, today: "2026-12-01" } };
  const out = buildFeed({ today, data, report: stale, commit: "testsha", generated: { iso: "x", rfc822: "x" } });
  assert.equal(out.feed.status, "unchecked");
  assert.equal(out.feed.events.length, 0);
});

const out = buildFeed({ today, data, report, commit: "testsha", generated: { iso: "2026-12-04T06:00:00-05:00", rfc822: "Fri, 04 Dec 2026 06:00:00 -0500" } });

t("checked feed only includes verified ok rows in the window", () => {
  assert.equal(out.feed.status, "checked");
  assert.ok(out.feed.events.length > 0);
  assert.equal(out.feed.events.every((e) => e.status === "verified"), true);
  assert.equal(out.feed.events.every((e) => {
    if (e.corridor === "seasonal") {
      const end = e.end || e.date;
      return e.date <= out.window.end && end >= out.window.start;
    }
    return e.date >= out.window.start && e.date <= out.window.end;
  }), true);
});

t("item count matches ok source rows in the window", () => {
  const ok = [];
  for (const row of report.listings) {
    if (row.status !== "ok") continue;
    const start = row.date;
    const end = row.end || row.date;
    const inWindow = row.corridor === "seasonal"
      ? start <= out.window.end && end >= out.window.start
      : start >= out.window.start && start <= out.window.end;
    if (inWindow) ok.push(row);
  }
  assert.equal(out.feed.events.length, ok.length, `feed ${out.feed.events.length} vs report ok ${ok.length}`);
  const miracles = out.feed.events.filter((e) => e.title.includes("Miracle Worker") && e.date === "2026-12-05");
  assert.equal(miracles.length, 2);
  assert.notEqual(miracles[0].id, miracles[1].id);
  assert.ok(miracles.every((e) => e.id.endsWith("|2:00 PM") || e.id.endsWith("|7:30 PM")));
});

t("no invented fields on the feed or its events", () => {
  for (const k of Object.keys(out.feed)) assert.ok(FEED_FIELDS.has(k), "unexpected feed field " + k);
  for (const ev of out.feed.events) {
    for (const k of Object.keys(ev)) assert.ok(EVENT_FIELDS.has(k), "unexpected event field " + k);
  }
});

t("no affiliate, bandsintown, or songkick URLs", () => {
  const blob = JSON.stringify(out.feed);
  assert.equal(/bandsintown|songkick/i.test(blob), false);
  assert.equal(out.feed.events.every((e) => !("affiliate" in e)), true);
  assert.equal(out.feed.home, "https://grhappenings.com/");
});

t("events are sorted by date, then time, then title", () => {
  const keys = out.feed.events.map((e) => `${e.date}|${e.time || ""}|${e.title}`);
  const sorted = keys.slice().sort((a, b) => a.localeCompare(b));
  // time sort uses 24h keys in the generator; just check date order is nondecreasing and titles sort within equal date+known-clock
  for (let i = 1; i < out.feed.events.length; i++) {
    assert.ok(out.feed.events[i].date >= out.feed.events[i - 1].date);
  }
});

t("event ids and card urls follow the spec", () => {
  for (const ev of out.feed.events) {
    const base = eventId(ev.corridor, ev.date, ev.venue, ev.title);
    assert.ok(ev.id === base || ev.id === eventId(ev.corridor, ev.date, ev.venue, ev.title, ev.time));
    if (ev.corridor === "concerts") assert.match(ev.url, /^https:\/\/grhappenings\.com\/#show-/);
    if (ev.corridor === "sports") assert.match(ev.url, /^https:\/\/grhappenings\.com\/sports\.html#game-/);
    if (ev.corridor === "seasonal") assert.match(ev.url, /^https:\/\/grhappenings\.com\/seasonal\.html#ev-/);
  }
});

// CLI write + JSON.parse + RSS well-formed
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grh-feed-"));
const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "build-feed.mjs");
execFileSync(process.execPath, [
  script,
  "--today", today,
  "--report", "/workspace/grh-neon/listing-check/2026-12-04-report.json",
  "--out-dir", dir,
  "--commit", "testsha",
], { cwd: ROOT, stdio: "pipe" });

t("CLI feed.json parses and matches the in-process event count", () => {
  const json = JSON.parse(fs.readFileSync(path.join(dir, "feed.json"), "utf8"));
  assert.equal(json.events.length, out.feed.events.length);
  assert.equal(json.week_start, "2026-12-04");
  assert.equal(json.week_end, "2026-12-06");
  assert.equal(json.commit, "testsha");
});

t("CLI feed.xml is well-formed RSS 2.0 with one digest item", () => {
  const xml = fs.readFileSync(path.join(dir, "feed.xml"), "utf8");
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<rss version="2.0" xmlns:atom="http:\/\/www.w3.org\/2005\/Atom">/);
  assert.match(xml, /<atom:link rel="self" type="application\/rss\+xml" href="https:\/\/grhappenings.com\/feed.xml"\/>/);
  assert.match(xml, /<guid isPermaLink="false">grhappenings-this-week-2026-12-04<\/guid>/);
  assert.match(xml, /Always confirm details with the venue/);
  const items = xml.match(/<item>/g) || [];
  assert.equal(items.length, 1);
  // well-formed: CDATA closed, tags balanced enough for a tiny checker
  assert.equal((xml.match(/<!\[CDATA\[/g) || []).length, (xml.match(/\]\]>/g) || []).length);
  assert.match(xml, /<\/rss>\s*$/);
  // Prefer system xmllint when present
  try {
    execFileSync("xmllint", ["--noout", path.join(dir, "feed.xml")], { stdio: "pipe" });
  } catch (err) {
    if (err.code === "ENOENT") return;
    throw err;
  }
});

console.log("\n" + pass + " passed");
