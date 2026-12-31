# Conversion Path

A/B testing for Shopify stores: build a variant in a visual editor, run it through a small script on the store, and
read the results per unique visitor.

## Run it locally

You need Node 20 or later and a PostgreSQL database.

```bash
npm install
cp .env.example .env      # then fill it in
npx prisma migrate deploy # create the tables
npm run dev
```

Open http://localhost:3000. To use the visual editor on a store that runs on your own machine, also set
`ALLOW_PRIVATE_PROXY_TARGETS=1`. It has no effect in production.

## Checks

```bash
npm run typecheck
npm run lint
npm run test:unit         # no database needed
npm test                  # everything
npm run build
```

`npm test` empties its database on every run. It uses `TEST_DATABASE_URL`, or
`postgresql://postgres:postgres@localhost:5432/cro_test`, and refuses any database without "test" in its name.

## How the parts fit together

| Part | Where |
| --- | --- |
| Script that runs on stores | `snippets/cro-snippet.ts`, built to `public/snippet.js` |
| Script inside the editor's preview | `snippets/editor-frame.ts`, built to `public/editor-frame.js` |
| The one format for variant changes | `src/lib/experiments/dom-changes.ts` |
| Reading a landing address, and what may leave the browser | `src/lib/tracking/landing.ts` |
| Turning that into a channel, campaign and ad | `src/lib/tracking/attribution.ts` |
| Receiving visits | `src/app/api/collect/route.ts` |
| Checkout pixel that stores paste into Shopify | `src/lib/tracking/pixel.ts` |
| Orders: saving, and checking against Shopify | `src/lib/tracking/orders.ts`, `reconcile.ts` |
| Ads and their cost, copied from Meta and Google | `src/lib/ads` |
| When outside data is read again | `src/lib/diagnosis/refresh.ts` |
| Counting visits step by step | `src/lib/diagnosis/visits.ts` |
| Comparing with a page's normal rate, and the minimums | `src/lib/diagnosis/compare.ts` |
| Findings and labelled reasons | `src/lib/diagnosis/diagnose.ts` |
| Ad against landing page, by AI | `src/lib/diagnosis/promise.ts` |
| Which pages lose the most orders, and for whom | `src/lib/roadmap/opportunities.ts` |
| Ranking, test length, learning from finished tests | `src/lib/roadmap/estimate.ts` |
| Test ideas, by AI | `src/lib/roadmap/ideas.ts` |
| Answering questions from the store's totals, by AI | `src/lib/roadmap/ask.ts` |
| Asking Claude one question | `src/lib/ai/structured.ts` |
| Which AI models are used | `src/lib/ai/models.ts` |
| Who sees which variant | `src/lib/experiments/bucketing.ts` |
| Launch, pause, resume, end, archive | `src/lib/experiments/lifecycle.ts`, `service.ts` |
| Results and the uneven-split warning | `src/lib/stats` |
| Plans, prices and limits | `src/lib/billing/plans.ts` |
| Who is signed in, and their role | `src/lib/auth/member.ts` |

`npm run build` rebuilds both scripts. After changing anything under `snippets/`, `src/lib/experiments/` or `src/lib/tracking/landing.ts`, run
`npm run snippet:build` and commit the result; a test fails if they are out of date.

Rules to keep:

- Every query for customer data filters by `organizationId`, taken from `getMemberFromRequest` and never from the request
  itself. `test/api` checks this from a second account.
- Integration tokens are only read and written through `src/lib/integrations/store.ts`, which encrypts them.
- Money only comes from Shopify, through signed updates or the check against its API. Nothing a browser sends sets an amount.
- On Shopify, the script stores and sends nothing until the visitor's privacy settings allow analytics.
- Orders are stored without names, emails or addresses. Don't add those fields to the order update list.
- Ad accounts are only read. `src/lib/ads` must never call an endpoint that changes anything.
- Every reason in the diagnosis carries its label, sample size and a link. Only our own numbers may be labelled "Measured",
  and what an AI model says is always an "AI guess".
- AI steps have no tools and get no contact details, only totals. The ranking, the money and the test length are always computed
  by our own code, and an idea only ever becomes a draft test.
- The editor's preview stays sandboxed without `allow-same-origin`. It runs the store's own code.

## Database changes

Migrations live in `prisma/migrations`. A database that was first created with `prisma db push` has no migration history,
so mark the starting point as done once, before the first deploy:

```bash
npx prisma migrate resolve --applied 0_init
npx prisma migrate deploy
```

The second migration makes integrations unique per account and type, and results unique per test and variant. If it stops
because of duplicates, remove the older rows and run it again.

On Vercel this is automatic. `scripts/prepare-deploy.mjs` runs before every build of the live site: it checks the settings
and applies new migrations. If something is wrong the build stops, and the version that is live stays live. Previews never
touch a database. `vercel.json` sets this build command, and it outranks the one in the project's dashboard.

## Sales without a Shopify app

A store needs two pieces of code: the snippet in `theme.liquid`, and the checkout pixel from Settings → Tracking, pasted
into Shopify's Customer events. The pixel reports each sale with its amount. Shoppers who decline analytics, refunds,
cancellations and post-purchase upsells are not included, and amounts come from the browser, so treat them as a measure
for comparing versions and not as accounting.

## Connecting Shopify (optional, hidden)

The app no longer offers this to customers. While a store is connected, Shopify's orders are used and the pixel's amounts
are ignored. A store can still be connected at `<app address>/api/auth/shopify?shop=<store>.myshopify.com`.


One Shopify app serves every store. Create it once in the [Dev Dashboard](https://dev.shopify.com/dashboard):

1. In a new app version, set the app URL to this app's address, turn off "Embed app in Shopify admin", add
   `<app address>/api/auth/shopify/callback` as a redirect URL, and request the `read_orders` scope. Release the version.
2. Under Settings → Access requests, turn on protected customer data access, level 1 only. Orders are refused without it.
3. Put the client ID and secret in `SHOPIFY_API_KEY` and `SHOPIFY_API_SECRET`.

Order updates need a public HTTPS address, so they don't reach a local copy. "Check against Shopify" on the Traffic page
does work locally.

## Connecting ads

Both need a public address for this app. After signing in, each customer picks the one ad account to read.

**Meta.** Create a Business app in [Meta for Developers](https://developers.facebook.com/apps) with Facebook Login and the
Marketing API. Add `<app address>/api/auth/meta/callback` as a valid OAuth redirect address, and put the app ID and secret
in `META_APP_ID` and `META_APP_SECRET`. People with a role in the app can connect their own ad accounts right away. For
customers' accounts Meta first has to approve the `ads_read` permission in App Review. A sign-in lasts about 60 days.

**Google.** In the Google Cloud project behind `GOOGLE_CLIENT_ID`, turn on the Google Ads API, add the scope
`https://www.googleapis.com/auth/adwords` to the consent screen, and add `<app address>/api/auth/google/callback` as a
redirect address. On the API's overview page, apply for Explorer access or higher: without it only test accounts can be read.
Google has no read-only scope for ads and may ask for a passkey at sign-in. A developer token is no longer needed.

**Clarity.** Its export gives totals for the last 3 days and allows 10 reads a day. The app uses two, every 12 hours at most.

## Settings

Every environment variable is listed in `.env.example`. Losing or changing `TOKEN_ENCRYPTION_KEY` makes stored
integration tokens unreadable, and customers would have to reconnect.
