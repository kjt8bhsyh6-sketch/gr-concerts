# Staging approve queue

Built 2026-12-01 to match the approved mockup (`/home/box/business/gr-happenings/mockups/approve-queue-2026-12-01/`, Bill: “Approve the queue mockup as shown,” Friday chat, 9:49 AM ET).

This is staging only. It never writes `concerts.js` and never deploys production. Approve and Reject only change a row’s status in the staging KV `grh-submit-staging`.

## Private-link gate (staging only)

Cloudflare Access / Zero Trust is **not** being activated (Bill, own words in Aria’s chat, 10:00 AM ET on 2026-12-01). Use a free private link with seeded test data only.

The queue lives on this hostname + path prefix only. Do **not** put a working queue page on GitHub Pages, and do **not** gate the whole staging Worker (the public submit form posts to `/submit-event`).

- Page: `https://grh-profiles-staging.grhappenings.workers.dev/queue`
- That prefix covers `/queue`, `/queue/`, and `/queue/api/*`

Leave ungated on the same hostname:

- `/health`
- `/submit-event` (and `/api/submit-event`)
- everything else the staging Worker already serves for the submit form

### How the token works

`QUEUE_LINK_TOKEN` is a staging-only Worker secret: 32 or more random bytes, encoded as base64url. It is not stored in this repo. The full staging URL with the token is kept only at `/workspace/grh-neon/approve-queue/private/queue-link.txt` (mode 600).

Every `/queue` and `/queue/api/*` request **fails closed** (403, body “This queue is private.”) unless the presented token matches the secret in constant time. The token is taken from:

1. The `t` query parameter on first visit. A successful GET of `/queue?t=…` sets an HttpOnly, Secure, SameSite=Strict cookie (`grh_q`, `Path=/queue`) and 303-redirects to `/queue` so the token is not left in the address bar.
2. That cookie on later visits and on `/queue/api/*`.

If the secret is unset, or the token is missing or wrong, the Worker returns 403 and does not list rows. Queue responses include `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer`.

### Seeded test data (current)

`QUEUE_LIVE_DATA` is off (unset). The queue seeds four fictional rows (`queue-seed:*` in `grh-submit-staging`). Names and emails are `@example.com` and marked **TEST DATA**. Real `pending:*` submissions from `submit.html` are never listed or edited.

Keep serving only the seeded test rows until a later, separate decision sets `QUEUE_LIVE_DATA=1` on the **staging** environment only. Even then, Approve/Reject would change status in `grh-submit-staging` only and would still not write `concerts.js`.

Production Worker `grh-profiles` and `grhappenings.com` stay untouched until Bill’s separate deploy yes. Production has no `SUBMISSIONS` binding on purpose.

## Deploy (staging Worker only)

```sh
cd worker
# Dry run first: must show name grh-profiles-staging, no grhappenings.com route, no production KV id.
wrangler deploy --env staging --dry-run
wrangler deploy --env staging
```

Never run bare `wrangler deploy` from this branch.

Set the secret `QUEUE_LINK_TOKEN` on **grh-profiles-staging only**. Never set it on production Worker `grh-profiles`, and never touch Pages production.

If uploading through the Cloudflare API instead of Wrangler, the script PUT must include `keep_bindings` covering at least `secret_text`, `secret_key`, `kv_namespace`, `plain_text`, and every other binding type already on the staging Worker, so existing secrets such as `TURNSTILE_SECRET` are preserved. List binding **names** before and after. If bindings cannot be guaranteed preserved, do not upload.

Do not commit the private-link URL or token.
