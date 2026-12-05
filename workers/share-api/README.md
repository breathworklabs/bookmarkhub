# Share API Worker

## Access counters

Cloudflare KV does not provide an atomic read-modify-write operation. The Worker
uses one Durable Object per share to authorize reads and update its access
count inside a storage transaction. This applies to unlimited links too, so a
revocation tombstone can reject a GET that read a stale KV value before the
share was deleted.

The first request seeds the Durable Object from the `accessCount` currently in
KV. Existing share links therefore keep their count after this Worker is
deployed. The Durable Object is authoritative after that first request; GETs
do not write counts back to KV. Limited links are still removed from KV when
the last allowed read is claimed.

## Deploying the Durable Object migration

Run the typecheck and deployment dry run before deployment:

```sh
npm ci
npm test
npm run typecheck
npx wrangler deploy --dry-run --env=""
```

Deploy with `npm run deploy`. Wrangler applies migration `v1` and creates the
SQLite-backed `ShareAccessCounter` class. Do not remove or rename the migration
tag or class after deployment. For the development Worker, use
`npx wrangler deploy --env dev`; it has a separate KV namespace and Durable
Object binding.

This migration does not rewrite share records. Existing links remain valid and
initialize their counter from the stored KV record on first access.
