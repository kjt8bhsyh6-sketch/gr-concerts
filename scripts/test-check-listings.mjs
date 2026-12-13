// Offline tests for scripts/check-listings.mjs (no network). Run: node scripts/test-check-listings.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pickListings, classify, toReportRow } from "./check-listings.mjs";

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("ok -", name); };

const data = {
  CONCERTS: [
    { artist: "Fixture Band", date: "2026-12-13", time: "7:00 PM", venue: "The Pyramid Scheme", genre: "Rock", link: "https://example.com/a" },
    { artist: "Later Band", date: "2026-12-27", time: "7:00 PM", venue: "The Pyramid Scheme", link: "https://example.com/b" },
    { artist: "Too Late Band", date: "2026-12-28", time: "7:00 PM", venue: "The Pyramid Scheme", link: "https://example.com/c" },
    { artist: "Past Band", date: "2026-12-12", time: "7:00 PM", venue: "The Pyramid Scheme", link: "https://example.com/d" },
  ],
  GAMES: [{ team: "Grand Rapids Griffins", opponent: "Milwaukee Admirals", date: "2026-12-19", time: "7:00 PM", venue: "Van Andel Arena", link: "https://example.com/g" }],
  SEASONAL: [
    { name: "Fixture Market", sort: "2026-11-18", end: "2026-12-24", location: "Fixture Plaza", type: "Market", when: "Nov 18–Dec 24", link: "https://example.com/m" },
    { name: "Ended Market", sort: "2026-11-01", end: "2026-12-12", location: "Fixture Plaza", type: "Market", when: "Nov", link: "https://example.com/e" },
    { name: "Future Market", sort: "2026-12-28", end: "2026-12-30", location: "Fixture Plaza", type: "Market", when: "Dec", link: "https://example.com/f" },
  ],
};

t("window is today through +14 days, inclusive; seasonal events overlap the window", () => {
  const items = pickListings(data, "2026-12-13", "2026-12-27");
  assert.deepEqual(items.map((i) => i.title).sort(), [
    "Fixture Band", "Fixture Market", "Grand Rapids Griffins vs Milwaukee Admirals", "Later Band",
  ]);
  assert.equal(items.find((i) => i.title === "Fixture Market").dateRange, true);
});

const item = { corridor: "concerts", title: "Fixture Band", venue: "The Pyramid Scheme", date: "2026-12-13", end: "2026-12-13", time: "7:00 PM", link: "https://example.com/a" };
const page = (body) => ({ status: 200, okHttp: true, finalUrl: item.link, body, ms: 5, error: null, skipped: null });
const longPad = " Lorem ipsum doloret.".repeat(40);

t("HTTP 404/410 is gone; 403/429/5xx, timeout, network error and skipped fetches are unreachable (never gone)", () => {
  assert.equal(classify(item, { status: 404, okHttp: false, body: "", finalUrl: item.link }).status, "gone");
  assert.equal(classify(item, { status: 410, okHttp: false, body: "", finalUrl: item.link }).status, "gone");
  for (const s of [403, 401, 429, 500, 503]) {
    assert.equal(classify(item, { status: s, okHttp: false, body: "", finalUrl: item.link }).status, "unreachable", "HTTP " + s);
  }
  assert.equal(classify(item, { status: null, okHttp: false, body: "", error: "timeout", finalUrl: item.link }).status, "unreachable");
  assert.equal(classify(item, { status: null, okHttp: false, body: "", error: "ECONNRESET", finalUrl: item.link }).status, "unreachable");
  assert.equal(classify(item, { skipped: "blocked host", finalUrl: item.link }).status, "unreachable");
});

t("a redirect to Bandsintown or Songkick is never followed into a verdict", () => {
  const r = classify(item, { ...page("<html>x</html>"), finalUrl: "https://www.bandsintown.com/e/123" });
  assert.equal(r.status, "unreachable");
  assert.match(r.differs[0], /blocked host/);
});

t("JSON-LD event with the same date, time and venue is ok", () => {
  const ld = { "@type": "Event", name: "Fixture Band", startDate: "2026-12-13T19:00:00-05:00", location: { "@type": "Place", name: "The Pyramid Scheme" } };
  const r = classify(item, page("<html><body><h1>Fixture Band</h1><p>Sunday December 13, 2026 7:00 PM at The Pyramid Scheme</p>" +
    '<script type="application/ld+json">' + JSON.stringify(ld) + "</script>" + longPad + "</body></html>"));
  assert.equal(r.status, "ok", JSON.stringify(r.differs));
});

t("JSON-LD event on a different date is changed", () => {
  const ld = { "@type": "Event", name: "Fixture Band", startDate: "2026-12-20T19:00:00-05:00", location: { "@type": "Place", name: "The Pyramid Scheme" } };
  const r = classify(item, page("<html><body><h1>Fixture Band</h1>" +
    '<script type="application/ld+json">' + JSON.stringify(ld) + "</script>" + longPad + "</body></html>"));
  assert.equal(r.status, "changed");
  assert.match(r.differs.join(" "), /2026-12-20/);
});

t("a cancelled eventStatus is changed", () => {
  const ld = { "@type": "Event", name: "Fixture Band", startDate: "2026-12-13T19:00:00-05:00", eventStatus: "https://schema.org/EventCancelled", location: { "@type": "Place", name: "The Pyramid Scheme" } };
  const r = classify(item, page("<html><body><h1>Fixture Band</h1>" +
    '<script type="application/ld+json">' + JSON.stringify(ld) + "</script>" + longPad + "</body></html>"));
  assert.equal(r.status, "changed");
});

t("a thin script-rendered page is unreachable, not gone", () => {
  const r = classify(item, page('<html><body><div id="root"></div></body></html>'));
  assert.equal(r.status, "unreachable");
});

t("report rows keep corridor/date/title/venue/link/status (the keys build-feed.mjs matches on)", () => {
  const row = toReportRow(item, { status: "ok", differs: [], warnings: [], httpStatus: 200, ms: 5 });
  for (const k of ["corridor", "title", "venue", "date", "link", "status"]) assert.ok(row[k], "missing " + k);
  assert.equal(row.status, "ok");
});

t("importing the module does not start a network run (CLI only runs when invoked directly)", () => {
  // Reaching this line already proves it; also check --help-free CLI refuses unknown flags.
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "check-listings.mjs");
  assert.throws(() => execFileSync(process.execPath, [script, "--nope"], { stdio: "pipe" }));
});

console.log("\n" + pass + " passed");
