# This-week events feed

Built Friday, Dec 4, 2026 (America/Detroit) for AWDE-15 Part 3 from the 2026-12-01 feed spec. **Live on grhappenings.com since 2026-12-13** (Bill's go on T-040). `feed.json` and `feed.xml` are static files in the repo root; they are regenerated from the daily routine and redeployed with the site.

## What it is

A static, first-party “this week in Grand Rapids” feed generated on the box from `concerts.js`, `sports.js`, and `seasonal.js`. No new dependencies, no paid add-ons. Buttondown stays a manual paste from `scripts/weekly-email.js` (RSS-to-email is +$9/month and is not enabled).

Production paths:

- `https://grhappenings.com/feed.json`
- `https://grhappenings.com/feed.xml` (RSS 2.0, one digest item per week)

## Window

- Start: today in America/Detroit (`week_start`)
- End: the coming Sunday, which is the end of the site’s current “This Week” bucket (`week_end`)
- Concerts and sports: `date` in that window. Seasonal events: `sort`–`end` overlaps the window.
- Past events and Later/Next Week shows stay out.

## Verification gate

A listing is included only when:

1. It is already in `concerts.js`, `sports.js`, or `seasonal.js`, and
2. The same-day listing-check report (`/workspace/grh-neon/listing-check/YYYY-MM-DD-report.json`) marked it **ok**.

`changed`, `gone`, `unreachable`, held items, and Bandsintown or Songkick links are omitted. If that morning’s check has not been run, the generator writes `status: "unchecked"` and an empty `events` list rather than re-using a stale all-clear.

The Dec 4, 2026 staging files were built against the 2026-12-04 listing-check report (ok=93, changed=0, gone=1, unreachable=71 of 165; this-week verified subset is in `feed.json`).

## Build

```sh
# After the same-day listing check:
node scripts/check-listings.mjs --today "$(date +%F)" --days 14 \
  --json /workspace/grh-neon/listing-check/$(date +%F)-report.json \
  --md   /workspace/grh-neon/listing-check/$(date +%F)-report.md

node scripts/build-feed.mjs \
  --today "$(date +%F)" \
  --report /workspace/grh-neon/listing-check/$(date +%F)-report.json \
  --out-dir .
```

Tests: `node scripts/test-build-feed.mjs` and `node scripts/test-check-listings.mjs` (no npm packages, no network).

Card `url` values are the site's canonical direct links (`https://grhappenings.com/?event=show-…`, `/sports?event=game-…`, `/seasonal?event=ev-…`), the same format the Share button uses. `source` is the official event or ticket page. Affiliate URLs are never copied into the feed. When two performances share corridor, date, venue, and title, the event `id` appends `|time` so each show stays unique.
