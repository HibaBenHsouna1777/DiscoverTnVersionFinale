# Database design

Postgres on **Neon** (free tier), with PostGIS (geo), pgvector (embeddings) and pg_trgm (fuzzy names).
Login is **Better Auth**, photos are in **Neon object storage** (bucket `media`, declared in `neon.ts`).
Every change is a file in `database/migrations/`, tested by `scripts/db/test.sh`.

## Platform layer

`20261212000000_platform.sql` sets up roles, the auth tables and `auth.uid()`, so row-level security works with any client:

- roles `anon`, `authenticated`, `service_role`
- the `auth` schema: Better Auth's `users`, `sessions`, `accounts`, `verifications` (uuid ids, snake_case)
- `auth.uid()`, which reads the user id that `lib/db` sets per transaction

The app connects with one pool (`lib/db`). `asUser(id, fn)` runs `fn` in a transaction as the
`authenticated` role with that user id, so RLS policies apply as before. `asAnon` does the same for
visitors. `asService` skips RLS (webhooks, cron, auth only).

Neon's free tier has no pg_cron. Scheduled jobs (billing cycle, partitions) run from GitHub Actions
(`.github/workflows/cron.yml`), which calls `/api/cron/<job>` with `CRON_SECRET`.

## Schemas

| Schema      | Holds                                                    | Exposed to the API |
|-------------|----------------------------------------------------------|--------------------|
| `app`       | geography, places, guides, bookings, reviews, itineraries | yes                |
| `billing`   | accounts, plans, subscriptions, invoices, usage           | yes (read-only)    |
| `analytics` | product events, partitioned by month                      | no                 |
| `private`   | helper functions used by policies and jobs                | no                 |

Content starts from the seed (regions, governorates, 46 cities). Places are added by admins and
by locals and guides through moderated contributions (`/contribute`, reviewed in `/admin`).

## Places

One `app.places` table replaces the per-city tables. Text fields are multilingual JSON
(`{"ar": …, "fr": …, "en": …}`). Each place records its sources and licences in `place_sources`.
Changes to a place's name, description or tags queue it in `embedding_jobs` for the embedding worker.

Search (`app.search_places`) merges keyword search (full text and trigram, accent-insensitive)
with vector search, using reciprocal rank fusion. Filters: city, category, radius.

### Open-data import

`npm run data:import` (with `node --env-file=.env.local`) fills the places from open data:

| Source | Gives | Licence |
| --- | --- | --- |
| OpenStreetMap (Overpass API) | places, coordinates, address, phone, website | ODbL 1.0 |
| Wikidata | names in ar/fr/en, short descriptions | CC0 |
| Wikipedia | intro paragraph of notable sights and cities | CC BY-SA 4.0 |
| Wikimedia Commons | photos, each with its own author and licence | per photo |

Each place goes to the nearest city (12 km, or 30 km for sights) and gets a completeness score
(`quality_score`). `private.import_places` writes them in batches. A rerun updates
places in place. A place a person has edited since the last import is left alone: the import
compares it with the fingerprint in `place_sources.content_hash`. City names, descriptions and
photos are only filled when empty, with their sources in `city_sources`. Downloads are cached in
`.data-cache/` (`--refresh` to fetch again, `--dry-run` to write nothing).

The licences require credit: the footer, the city page and the place page show
"© OpenStreetMap contributors", the Wikipedia/Wikidata sources and each photo's author.

## Bookings

Clients cannot insert bookings. `app.create_booking()` takes the user from the JWT and
computes the price from the guide's rates and the commission from the guide's plan.
A database constraint (`no_double_booking`) makes overlapping bookings for one guide impossible,
even under concurrent requests. An idempotency key makes retries safe.

## Subscriptions

```
account ──< account_members >── user           person, or business with a team
account ──< subscriptions ──< subscription_items >── price >── plan >── product
plan ──< plan_features >── feature             what a plan unlocks, and how much
account ──< usage_counters                     atomic quota checks
account ──< invoices ──< payments              amounts in millimes
```

- **Many subscriptions per account**: a business can hold Business Featured and Guide Pro
  at the same time. A partial unique index allows only one *live* subscription per product.
- **Entitlements, not plan names, in code**: the app asks `billing.entitlement(account, 'ai_trip_plans')`,
  never "is this user premium". New plans need no code change.
  Each feature says how plans combine (`max`, `min`, `sum`). Example: commission takes the lowest rate.
- **Quotas are atomic**: `billing.consume_quota()` increments a counter only while it stays
  under the limit, in a single statement, so parallel requests cannot overspend.
- **Provider-agnostic**: Tunisian gateways (Konnect, Flouci) take payments but don't run
  subscriptions. So the database runs the billing cycle (`billing.run_billing_cycle()`, called every 30 minutes by the cron workflow):
  renewal invoices, a 7-day grace period with access kept, then expiry.
  Providers only report payments through `billing.record_payment()`, which is idempotent
  (`unique (provider, provider_payment_id)`).
- **Audit trail**: every status change is written to `subscription_events` with a reason.
- **Webhooks**: stored raw in `billing.webhook_events` first (primary key on provider + event id),
  then processed. Redelivery is a no-op.
- **Writes**: customers can only read their billing data and cancel. Every other write
  goes through the service role (webhook handler, scheduled jobs).

## Built to grow

- Time-ordered UUIDs (v7) keep primary-key inserts at the end of the index.
- `analytics.events` and `billing.usage_events` are partitioned by month. Old months can be
  detached and archived to Parquet without locking. BRIN indexes keep time scans cheap.
  Partitions are created ahead of time by a daily job.
- Hot queries have partial indexes (`published` places per city and category, renewals due, open invoices).
- Every foreign key used in joins is indexed.
- RLS policies call `auth.uid()` through `(select …)`, so it runs once per query, not once per row.
- The app connects through Neon's pooled endpoint; migrations use the direct one. Search results can be cached in Redis.

## Security model

- RLS is on for every table. No policy means no access.
- Roles live in `app.user_roles`, not in the profile users can edit.
- Business owners edit only practical fields of listings they claimed (enforced by a trigger).
- Guides cannot approve or verify themselves. `app.set_guide_status()` is admin-only.
- Embeddings and job queues are visible to the service role only.

## Commands

```bash
npm run db:dev        # local Postgres 17 on :5433 (Docker), migrations + seed
npm run db:test       # migrations + seed + pgTAP tests in a throwaway container
npm run db:migrate    # apply pending migrations to DATABASE_URL (Neon)
npm run auth:check    # end-to-end Better Auth + RLS checks against DATABASE_URL
npm run api:check     # API checks against a running app (BASE=http://localhost:3000)
npm run pages:check   # public pages and redirects against a running app
```
