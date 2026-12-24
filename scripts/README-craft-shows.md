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
