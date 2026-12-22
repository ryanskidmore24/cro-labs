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
| Who sees which variant | `src/lib/experiments/bucketing.ts` |
| Launch, pause, resume, end, archive | `src/lib/experiments/lifecycle.ts`, `service.ts` |
| Results and the uneven-split warning | `src/lib/stats` |
| Plans, prices and limits | `src/lib/billing/plans.ts` |
| Who is signed in, and their role | `src/lib/auth/member.ts` |

`npm run build` rebuilds both scripts. After changing anything under `snippets/` or `src/lib/experiments/`, run
`npm run snippet:build` and commit the result; a test fails if they are out of date.

Rules to keep:

- Every query for customer data filters by `organizationId`, taken from `getMemberFromRequest` and never from the request
  itself. `test/api` checks this from a second account.
- Integration tokens are only read and written through `src/lib/integrations/store.ts`, which encrypts them.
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

## Settings

Every environment variable is listed in `.env.example`. Losing or changing `TOKEN_ENCRYPTION_KEY` makes stored
integration tokens unreadable, and customers would have to reconnect.
