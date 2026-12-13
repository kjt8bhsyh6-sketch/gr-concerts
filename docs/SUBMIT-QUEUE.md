# Submit-an-event queue: review and purge (operator runbook)

Live since the T-032 ship. Submissions from https://grhappenings.com/submit land in the **private** Workers KV namespace `grh-submit` (id `c706e333d4114d3da27e37b8a0714cbe`, binding `SUBMISSIONS` on the `grh-profiles` Worker). Nothing is published automatically and there is no public list endpoint.

## What is stored

- `pending:<America/Detroit ISO time>:<random id>` holds the event fields plus the submitter's name and email. No IP, no Turnstile token.
- `rl:submit:<hash>` is the rate-limit counter (salted SHA-256 of the IP; deleted by KV within about 1 h 1 min).

## Retention (matches privacy.html "Event submissions", Sue's wording; do not edit that text without her)

- **Hard backstop in code:** every `pending:` record is written with `expirationTtl = 2592000` seconds (30 days). KV deletes it automatically 30 days after it was received, even if nobody purges it. Consequence: a submission nobody reviews inside 30 days disappears. Review at least weekly.
- **Promise to submitters:** after we publish or decline a submission we delete the name, email and other contact details within 30 days. The backstop makes that true at the outside; delete sooner by hand (below) once a submission is decided.
- **Spam:** the form has no separate spam queue. Obvious spam is simply deleted by hand or expires with the 30-day backstop (inside the 7-day-spam line only if deleted by hand; delete spam within 7 days of receipt).
- Only The Canasta Club team members who review the queue should run these commands.

## Review (read-only)

Run from `worker/` with a logged-in Wrangler (OAuth login; never paste a token into a file or chat):

```sh
npx wrangler kv key list --namespace-id c706e333d4114d3da27e37b8a0714cbe --prefix pending: --remote
npx wrangler kv key get  --namespace-id c706e333d4114d3da27e37b8a0714cbe --remote "<key from the list>"
```

Always verify the show on the live **primary source** the submitter linked before adding anything to `concerts.js`. Never list a show from the submission alone.

## Purge a decided submission

```sh
npx wrangler kv key delete --namespace-id c706e333d4114d3da27e37b8a0714cbe --remote "<key>"
```

Weekly routine: list `pending:`, decide each (publish after verification, or decline), delete decided keys the same day, delete spam. A key older than 30 days is already gone.

## Escape on read

Stored values are the submitter's raw text (trimmed and length-capped only). If a future admin page, email digest, spreadsheet or CSV export shows them, escape HTML on output and neutralise a leading `=`, `+`, `-` or `@` before opening in a spreadsheet. `source` can be any http(s) link: open it with care.

## Limits and rollback

- Rate limit: 5 accepted submissions per salted-hash IP per hour. Workers KV free plan allows 1,000 writes/day for the whole account (shared with profiles); each accepted submission is 2 writes.
- Secrets `TURNSTILE_SECRET` and `IP_HASH_SALT` live only on the Worker (Cloudflare dashboard / `wrangler secret put`), never in git. Rotate the salt by putting a new value; counters expire within the hour.
- Worker rollback: version `339c6d5f-b878-4a49-934c-763ce872a131` (before submit-event).
