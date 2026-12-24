# Craft Shows Phase 1 Collector Pilot

Zero-AI collector (`scripts/collect-craft-shows.mjs`) for the GR Happenings **Craft Shows** tab.

## How it works
1. **Honest fetching:** Requests a curated list of craft-specific public sources using `User-Agent: GRHappeningsLinkCheck/1.0 (+https://grhappenings.com)` and honors `ETag` / `Last-Modified` (`304 Not Modified`).
2. **Area & craft filters:** Keeps only upcoming events in the full GR Happenings area (`NEAR` towns from `venues.js`) whose titles match craft shows, craft fairs, bazaars, vendor fairs, or artisan/makers markets, while excluding craft classes, workshops, and kids' programs.
3. **Parsed-event-list hash gate:** Computes a deterministic SHA-256 hash over each source's sorted parsed event list (never raw HTML bytes, which churn on CSRF tokens and random IDs) and compares against `scripts/craft-shows-state.json`. Unchanged sources exit with 0 changes and 0 LLM tokens.
4. **Truth gate:** The collector never edits `craft-shows.js` automatically. Newly discovered leads must be verified on a live primary organizer/venue source before being added to `craft-shows.js`.

## Usage
```bash
# Dry run (does not write state file)
node scripts/collect-craft-shows.mjs --dry-run

# Normal run (updates scripts/craft-shows-state.json)
node scripts/collect-craft-shows.mjs
```

## Deployment note
`scripts/deploy-pages.sh` removes `scripts/` before deploying to Cloudflare Pages, so the collector and its state file stay out of the public site bundle.

## Indie venue watchlist (added 2026-12-24, Bill-approved)
Seven venue-owned sources were added to `SOURCES` in `scripts/collect-craft-shows.mjs` (17 sources total). They are **watch sources only**: the collector never edits `craft-shows.js`, and a person confirms any hit on the venue page before it is listed. Littlefoot Coffee Roasters is not included (its makers markets were evidenced only on aggregators).

| Source id | Venue | URL | Parser |
|---|---|---|---|
| `indie-city-built` | City Built Brewing Company | https://www.citybuiltbrewing.com/events?format=json | Squarespace events JSON |
| `indie-downtown-market` | Grand Rapids Downtown Market | https://www.downtownmarketgr.com/public-events?format=json | Squarespace events JSON |
| `indie-fulton-street-market` | Fulton Street Market | https://www.fultonstreetmarket.org/events?format=json | Squarespace events JSON |
| `indie-studio-park` | Studio Park Holiday Market (Arts Marketplace) | https://www.studioparkgr.com/holiday-market | HTML page text |
| `indie-made-market` | Made Market at the Goei Center | https://mademkt.com/markets/grand-rapids/ | HTML (WordPress) |
| `indie-gram` | Grand Rapids Art Museum, Merchants + Makers page | https://www.artmuseumgr.org/events/merchants-makers-at-gram | JSON-LD Event |
| `indie-lowell-arts` | Lowell Arts Artist Market | https://www.lowellarts.org/gallery-exhibits/artist-market | HTML page text |

Rules for indie sources:
- **Market filter:** titles must name a market, makers, artisan, handmade, craft, vendor, bazaar, art fair, or pop-up, and must not be a class, workshop, concert, music night, open mic, trivia, karaoke, yoga, food truck, farmers' market, rummage sale, or reception. The GRAM page is watched by URL, so its event is kept even when the event name changes (live on 2026-12-24 it is "Create & Collaborate at GRAM", described as an "Artist and Maker Market").
- **Running multi-day markets:** Squarespace moves an event to "past" once its start date passes. A multi-day market listed under "past" is kept only while it has not ended and its start date is still listed on the page.
- **Studio Park year:** the page shows "November 18 – December 23" with no year. The year comes from the page's own footer copyright year (or the Last-Modified date), never from today's date, so the parsed date does not drift at New Year.
- **Hash gate:** unchanged. Each source's SHA-256 is computed over its filtered, normalized event list (title, date, venue, URL), never raw page bytes.
- **Format guard:** if an indie page stops returning the structure its parser expects (invalid Squarespace JSON, missing JSON-LD, redesigned HTML), that source is reported as failed and its stored hash and items are kept, rather than being hashed as an empty list.

Offline tests for these parsers are in `scripts/test-craft-shows.mjs` (`node --test scripts/test-craft-shows.mjs`).
