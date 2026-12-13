# HissaNest
Making splits easy among friends in a "Stay".

Dashboard opens for existing Stay members. Desktop navigation uses the sidebar. Phones use the bottom bar. Find Join Stay, New Stay, the default Stay preference for multiple Stays and sign-out under Settings.

Record expenses you paid from Dashboard or Expenses. Enter the total and bill date, then review the equal shares. Common bills include all owners who were members on the bill date, even when away. For other purchases explicitly select participants. Odd paise go to participants in stable ID order. Only the payer can remove an expense while the month is open. Remove and re-enter to correct a mistake.

Settlements shows estimates until an admin finalizes the month. Finalization is available from the last day in India after everyone with a nonzero balance links their account. It permanently locks expenses and dates. Debtors can record payment once for all listed recipients. This is self-reported and sends no money. See [the roadmap](docs/STAY-PLAN.md).

## Development

Start with [ADR 0](adr/adr_0.md) and the [feature decision index](adr/README.md). Define the contract, write a failing example, implement the behavior, then run `npm run verify`. Verification uses a temporary database and needs no environment file.

| Path | Purpose |
| --- | --- |
| [src/client](src/client) | React screens, browser requests and styles |
| [src/contracts](src/contracts) | Request and response schemas and inferred types |
| [src/domain](src/domain) | Pure ledger calculations shared by browser and server |
| [src/server](src/server) | Stay service, access checks and SQL |
| [src/shared](src/shared) | Environment-independent app constants |
| [tests](tests) | Unit, contract and integration suites |
| [api](api), [public](public) | Vercel entry point and web assets |
| [prisma](prisma), [scripts](scripts) | Database definitions and explicit operational commands |
| [adr](adr), [docs](docs), [demo](demo) | Decisions, evolving proposals and the standalone mockup |

## Local preview

Use Node 24 or 26 with TypeScript support. Run `npm ci`, `npm test`, then `npm run offline`. Open http://localhost:4390 using a normal browser with passkeys. Select Create an account. Local registration needs no signup code. Choose Home all month, then tap any days away. Unconfirmed dates remain unknown. The default start is the first day of the displayed month. India time and INR are assumed.

For hosted storage, copy `.env.example` to `.env.local` and set `PRISMA_CONNECTION_STRING`. Follow step 2 below for a new database. Run `npm start` and open http://localhost:4391. It fails closed if the hosted schema cannot be accessed. Run `npm run check:db` to verify it and exercise a rolled-back Stay and calendar write.

Use `npm run offline` on http://localhost:4390 for the independent PGlite sandbox under .local-db. Keep this directory private. Registration and Stay records are separate in the two databases. Localhost passkeys can appear in both ports’ pickers, so choose one associated with the current database. Do not use a tunnel. A passkey created on localhost will not follow you to another hostname. The hosted preview writes real records to Prisma. Your passkey provider may sync the credential.

The earlier mock dashboard is in demo/. To rebuild it use `cd demo && npm run --prefix .. build:demo`. It is separate from the new app.

## Private Vercel deployment checklist

1. Use a stable HTTPS production hostname for passkeys. Keep previews on separate test databases and domains. Do not expose production credentials to pull requests. Use the repository root as the project root, Node 24, npm ci, npm run build, output public. The api/stay.ts Node function is same-origin. Never expose the project root as static files.
2. Only for a new database. Back up the target and confirm the database identity privately. Review prisma/migrations/001_hissanest/migration.sql. From this directory run `node --env-file=.env.local scripts/install.ts --create-hissanest` once using a migration credential. This is an explicit, transactional schema creation, separate from builds. It refuses an existing hissanest schema. The SQL migration is authoritative. The Prisma model is a reference, not a command to run db push. The application uses pg with parameterized SQL and sets search_path inside each transaction.
3. [Prisma Postgres does not support custom database roles](https://www.prisma.io/docs/postgres/faq). Keep the database dedicated to HissaNest and enforce authorization on the server. Supply PRISMA_CONNECTION_STRING, APP_ORIGIN (exact HTTPS origin without trailing slash), and SIGNUP_CODE (at least 32 random bytes encoded as base64url) as private server environment variables scoped to the test project. Use a separate credential for deployment where available. Never expose these values to client bundles or logs.
4. Share the registration code privately with approved users. Rotate it after signup. It gates new accounts only. Each housemate also needs the admin's single-use 48-hour invitation to claim a slot. Regenerate it to invalidate a leaked code. Store a synced passkey. No account recovery, second credential, session management screen or member removal yet. Finish those controls before using sensitive real-world records.
5. Configure edge request limits before public launch, especially for POST /api/stay. Origin checks and the app's login challenge throttle alone cannot prevent quota exhaustion. Set usage alerts for both providers. Run tests and smoke-test sign-up, sign-in, invitations, calendar edits and sign-out on an isolated staging hostname. Check production logs for errors without logging credentials, cookies or request bodies.
6. Promote a tested build. Keep database changes additive so the previous app still runs. Check sign-in and reads. Revert to the prior deployment if needed. App rollback does not undo database changes. Monitor the application and database separately. Free plans may suspend requests under heavy use.
