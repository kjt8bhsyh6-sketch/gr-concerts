# Staging approve queue

Built 2026-12-01 to match the approved mockup (`/home/box/business/gr-happenings/mockups/approve-queue-2026-12-01/`, Bill: “Approve the queue mockup as shown,” Friday chat, 9:49 AM ET).

This is staging only. It never writes `concerts.js` and never deploys production. Approve and Reject only change a row’s status in the staging KV `grh-submit-staging`.

## Path prefix to gate with Cloudflare Access

Aria is enabling Zero Trust. Do **not** attach Access to GitHub Pages (it cannot be gated) and do **not** gate the whole staging Worker (the public submit form posts to `/submit-event`).

Gate **only** this hostname + path prefix, Free plan, allowlist Bill, Friday, and Aria:

- Application URL / path prefix: `https://grh-profiles-staging.grhappenings.workers.dev/queue`
- That prefix covers:
  - `https://grh-profiles-staging.grhappenings.workers.dev/queue`
  - `https://grh-profiles-staging.grhappenings.workers.dev/queue/`
  - `https://grh-profiles-staging.grhappenings.workers.dev/queue/api/*`

Leave ungated on the same hostname:

- `/health`
- `/submit-event` (and `/api/submit-event`)
- everything else the staging Worker already serves for the submit form

Do not put a working queue page on `kjt8bhsyh6-sketch.github.io`.

## What the Worker already does (second check)

Every `/queue` and `/queue/api/*` request **fails closed** unless both are present:

1. `Cf-Access-Jwt-Assertion` — a three-part JWT-shaped value
2. `Cf-Access-Authenticated-User-Email` — a non-empty email

If `QUEUE_ALLOWED_EMAILS` is set (comma-separated, a Worker var, not a secret), the email must also be on that list. Until it is set, any request with both headers is accepted by this second check, so Access in front of the path is the real gate. Spoofed headers on the public `workers.dev` URL only ever see **seeded test data**.

No Access signup, no Access policy, and no new secrets were added from this branch.

## Seeded test data (current)

`QUEUE_LIVE_DATA` is off (unset). The queue seeds four fictional rows (`queue-seed:*` in `grh-submit-staging`). Names and emails are `@example.com` and marked **TEST DATA**. Real `pending:*` submissions from `submit.html` are never listed or edited.

## Access delta — change these once the login gate is confirmed

After Aria confirms the Access login screen works on the staging `/queue` URL (and only then):

1. Keep the path prefix above; do not widen it to the whole `workers.dev` hostname.
2. Optional but stronger: set the Worker var `QUEUE_ALLOWED_EMAILS` to the three allowlisted addresses (Bill, Friday, Aria). Still not a secret.
3. Optional next step (needs the Access team domain and application AUD, which are identifiers, not secrets): verify the JWT signature against Cloudflare’s JWKS (`https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`) and check the `aud` claim. Not implemented yet because the team name is not in this repo.
4. After (1)–(2) are confirmed: set `QUEUE_LIVE_DATA=1` on the **staging** environment only. Then the API may list real `pending:*` rows and Approve/Reject may change those rows’ status in `grh-submit-staging` still without writing `concerts.js`.
5. Production Worker `grh-profiles` and `grhappenings.com` stay untouched until Bill’s separate deploy yes. Production has no `SUBMISSIONS` binding on purpose.

Until step 4, keep serving only the seeded test rows.

## Deploy (staging Worker only)

```sh
cd worker
# Dry run first: must show name grh-profiles-staging, no grhappenings.com route, no production KV id.
wrangler deploy --env staging --dry-run
wrangler deploy --env staging
```

Never run bare `wrangler deploy` from this branch.
