// Tests for the public events feed isFree flag. No network, no deps. Run: node worker/test/public-events.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { isFreeText } from "../src/is-free.js";
import { buildEvents } from "../src/public-events.js";
const root = fileURLToPath(new URL("../../", import.meta.url));
let pass = 0; const t = async (name, fn) => { await fn(); pass++; console.log("ok -", name); };

await t("true positives (wording used by real listings)", () => {
  for (const s of [
    "GRCC Student Honor Recital (free)", "Hairbanger's Ball \u2013 80's Hair Rock (free; Wawy\u00e9 Oasis)",
    "Zion Lion \u2013 Reggae Pool Party (free, all ages; Wawy\u00e9 Oasis)", "The Insiders \u2013 Tom Petty Tribute (free, 21+; Wawy\u00e9 Oasis)",
    "FREE - Improv Jam-a-lama-ding-dong (Stay for the sing-song!)", "Free Show Friday: The Mannequins + The Bloody Pickups + Secret Satan (ROCK!)",
    "Free Show Friday: Erin Monroe Plays The Civil Wars (folk/americana, no cover, 21+)", "Open Mic Night, no cover",
  ]) assert.equal(isFreeText(s), true, s);
  assert.equal(isFreeText("Holland Kerstmarkt", "Select Fri\u2013Sat Nov 20\u2013Dec 19 \u00b7 free admission, 45 artisan & food booths"), true);
});
await t("false-positive traps stay false", () => {
  for (const s of [
    "Iliza Shlesinger \u2013 Free Nights & Weekends", "Movements \u2013 Happier Now USA Tour 2027 (with Free Throw, Wayside, Bike Routes)",
    "Concert (free parking)", "Concert (free parking; tickets $20)", "Gala (free gift with ticket)", "Buy one get one free night", "Show \u2013 free with admission",
    "Park Theatre Foundation's 25th Birthday Bash (pay what you can)", "Concert (free for kids, $10 adults)", "Concert \u2013 not free", "Show, no cover before 8, $10 after",
    "Free Beer & Hot Wings Night", "Freedom Fest", "Duty Free Tour", "Concert \u2013 free to enter the lottery", "",
  ]) assert.equal(isFreeText(s), false, s);
  assert.equal(isFreeText("Santa Meet & Greet", "Saturdays \u00b7 1\u20134 PM (included with admission)"), false);
  assert.equal(isFreeText("Exhibit", "free admission for kids under 12"), false);
  assert.equal(isFreeText("Exhibit", "kids free admission with a paying adult"), false);
  assert.equal(isFreeText("Magic at the Mill", "5\u20139 PM \u00b7 ($10 adults, $5 ages 3\u201315) free admission for toddlers"), false);
  assert.equal(isFreeText("Zoo", "free admission, $5 parking"), false);
  assert.equal(isFreeText(undefined, null), false);
});

const src = {
  venues: '"Test Hall": "1 Main St, Grand Rapids, MI 49503",',
  concerts: 'const CONCERTS = [\n  { week:"this", artist:"Free Piano Night (free)", venue:"Test Hall", date:"2030-01-02", time:"7:30 PM", genre:"Classical", link:"https://example.com/a" },\n  { week:"this", artist:"Big Band (free parking)", venue:"Test Hall", date:"2030-01-03", time:"8:00 PM", genre:"Jazz", link:"https://example.com/b" },\n  { week:"this", artist:"No Price Info", venue:"Test Hall", date:"2030-01-04", genre:"Rock" },\n];',
  sports: 'const GAMES = [\n  { team:"Griffins", opponent:"Rivals", date:"2030-01-05", time:"7:00 PM", venue:"Test Hall", link:"https://example.com/g" },\n];',
  seasonal: 'const SEASONAL = [\n  { type:"Christmas Market", name:"Test Market", location:"Test Hall", when:"Dec 1\u201320 \u00b7 free admission", sort:"2030-01-06", link:"https://example.com/m" },\n  { type:"Lights", name:"Test Lights", location:"Test Hall", when:"Dec 1\u201320 \u00b7 $10 per car", sort:"2030-01-07", link:"https://example.com/l" },\n];',
};
const NOW = new Date("2029-12-31T12:00:00Z");
await t("every feed event has boolean isFree; existing fields are untouched", async () => {
  const ev = await buildEvents(src, NOW);
  assert.equal(ev.length, 6);
  const by = Object.fromEntries(ev.map(e => [e.title, e]));
  assert.equal(by["Free Piano Night (free)"].isFree, true);
  assert.equal(by["Big Band (free parking)"].isFree, false);
  assert.equal(by["No Price Info"].isFree, false);
  assert.equal(by["Griffins vs. Rivals"].isFree, false);
  assert.equal(by["Test Market"].isFree, true);
  assert.equal(by["Test Lights"].isFree, false);
  for (const e of ev) {
    assert.equal(typeof e.isFree, "boolean");
    assert.deepEqual(Object.keys(e).filter(k => k !== "isFree" && k !== "end"), ["id", "title", "start", "allDay", "venue", "city", "url", "category", "timeText"]);
  }
});
await t("ids are unchanged by isFree (clients' saved events keep working)", async () => {
  const ev = await buildEvents(src, NOW);
  assert.match(ev[0].id, /^[0-9a-f]{16}$/);
  assert.equal(ev[0].id, (await buildEvents(src, NOW))[0].id);
});
await t("real repo data: classifier never marks free without explicit wording; ambiguous 'free' mentions listed for review", async () => {
  const rd = f => fs.readFileSync(root + f, "utf8");
  const ev = await buildEvents({ concerts: rd("concerts.js"), sports: rd("sports.js"), seasonal: rd("seasonal.js"), venues: rd("venues.js") }, new Date("2000-01-01T12:00:00Z"));
  assert.ok(ev.length > 100);
  const free = ev.filter(e => e.isFree);
  for (const e of ev) assert.equal(typeof e.isFree, "boolean");
  for (const e of free) {
    const text = e.title + " | " + (e.timeText || "");
    assert.ok(/\(\s*free\b|^\s*free\b|no cover|free admission/i.test(text), "no free wording: " + text);
    assert.ok(!/\$\s*\d/.test(text), "price in free listing: " + text);
    assert.notEqual(e.category, "Sports");
  }
  const review = ev.filter(e => !e.isFree && /\bfree\b|no cover|donat|pay what/i.test(e.title + " " + (e.timeText || "")));
  console.log("   free events in repo data:", free.length, "of", ev.length, "| 'free' mentions left false (review):", review.length);
  for (const e of review) console.log("   REVIEW:", e.title.slice(0, 90));
});
console.log(pass + " passed");
