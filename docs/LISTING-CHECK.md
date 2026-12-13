# Listing checker (review only)

`scripts/check-listings.mjs` fetches each concert, sports, and seasonal listing's own event or ticket URL for today through +14 days (America/Detroit) and reports whether the page still shows the same date, time (when the listing has one), and venue.

It **never edits** `concerts.js`, `sports.js`, or `seasonal.js`. It does not fetch Bandsintown or Songkick.

```bash
node scripts/check-listings.mjs
node scripts/check-listings.mjs --today 2026-12-01 --days 14 --out-dir /tmp/listing-check
```

Statuses: `ok`, `changed`, `gone`, `unreachable`. Unreachable (403, timeout, challenge, script-rendered page) is not gone. Changed and gone items are holds for Bill — do not auto-remove.

Production since 2026-12-13 (Bill's go). Run it each morning before building the feed, writing the report where `build-feed.mjs` expects it:

```bash
node scripts/check-listings.mjs --today "$(date +%F)" --days 14 \
  --json /workspace/grh-neon/listing-check/$(date +%F)-report.json \
  --md   /workspace/grh-neon/listing-check/$(date +%F)-report.md
```

Tests (offline, no network): `node scripts/test-check-listings.mjs`.
