# HissaNest
Split expenses with the people in your Nest.

Connect an MCP client at `https://hissanest-mcp.vercel.app/mcp` with OAuth. Manage access in Settings → Connected apps. Every external write requires a separate browser approval. See the [connection guide](docs/mcp-dev.md) and [tool catalogue](docs/mcp-tools.md).

Dashboard opens for existing Nest members. On desktop, use the panel button at the top of the sidebar to collapse or expand the floating sidebar. This device remembers your choice. Phones use the bottom bar. Find Join Nest, New Nest and the default Nest preference under Settings. Open your profile at the top right to sign out.

Use Nest settings to add, replace or remove a private account photo. Choose a JPEG, PNG or WebP up to 10 MB. Check the circular preview before saving. Only the cropped thumbnail is uploaded.

Record expenses you paid from Dashboard or Expenses. Enter the total and bill date, then review the equal shares. Common bills include all owners who were members on the bill date, even when away. For other purchases explicitly select participants. Odd paise go to participants in stable ID order. Only the payer can remove an expense while the month is open. Remove and re-enter to correct a mistake.

The Nest admin sets a monthly settlement opening day and payment method in Settings. Settlements open at midnight in India on that day or earlier via Open now. Direct offsets each pair. Simplified combines debts. The first payment or credit locks the method for that month. Choose Settle to record money already sent, up to the remaining amount. Corrections and late bills adjust unpaid amounts while preserving receipts. Previously finalized months remain locked for expense edits. See [ADR 023](adr/adr_023_rolling_settlements.md).

Before deploying this change to an existing database, apply [migration 007](prisma/migrations/007_settlements/migration.sql), [008](prisma/migrations/008_profile_photos/migration.sql), [009](prisma/migrations/009_entertainment_kinds/migration.sql) and [010](prisma/migrations/010_entertainment_merchants/migration.sql) in order if pending. Commit 009 before starting 010. The offline server runs them automatically.

## Nest Staff

Admins add people and set a single salary for all their roles. Residents can record salary payments under Nest Staff or Expenses → Add expense → Staff salary. Search for Cook or Maid to find the same option. For an existing bill, use Expenses → ⋮ → Link to staff. The payer or admin can correct a link without changing the bill or settlements. Review possible duplicates before confirming another payment. See [ADR 015](adr/adr_015_nest_staff.md).

For an existing deployment with migrations through 016, apply [017](prisma/migrations/017_nest_staff/migration.sql) and commit it before running [018](prisma/migrations/018_staff_merchant/migration.sql). Apply [019](prisma/migrations/019_nest_alerts/migration.sql) before deploying the alerts tray. See [ADR 016](adr/adr_016_nest_alerts.md) for salary alerts and retention.

## Monthly budgets

Admins can set a Nest limit for shared bills. Everyone, including guests, can privately budget their own shares per Nest. Use Dashboard or Settings to set a monthly limit, override one month or disable it. Past open months only allow one-month changes. Finalized months are read-only. A suggested amount is available when each of the preceding three completed months has spending in that scope.

Warnings start at 80% and 100%. Review split shows the effect of increases before saving. Projected spending uses the dashboard estimate. Neither payments nor credits consume a budget. Limits do not block expenses or carry unused amounts forward.

Apply [migration 015](prisma/migrations/015_budgets/migration.sql) after the Nest roles and audit migrations before deploying. Existing Nests have no limits until someone sets one. See [ADR 12](adr/adr_012_monthly_budgets.md) for permissions, monthly overrides and warning rules.

Apply [023](prisma/migrations/023_settlement_view/migration.sql) after 022 before deploying the Nest settlement display setting. Apply [024](prisma/migrations/024_rolling_settlements/migration.sql) next, before deploying the rolling app and MCP gateway. The existing Nest view preference becomes the default payment method. Pause legacy writes during the transition.

Apply [025](prisma/migrations/025_perf_security_hardening/migration.sql) next for additive RLS, view invoker security, expiry/lookup indexes, audit trigger `search_path` pinning, and staff photo size bounds.

Apply [026](prisma/migrations/026_server_policy/migration.sql) in the same transaction as 025. For a non-owner server, provision a dedicated private `hissanest_runtime` role with the required SQL privileges and use `SET LOCAL hn.runtime_role = 'hissanest_runtime'` before 026. Never give that role to browser or public API users. Owner deployments omit the setting. Verify reads and writes under the serving identity before committing. See [ADR 024](adr/adr_024_runtime_hardening.md).

## Development

Start with [ADR 0](adr/adr_000_engineering_standards.md) and the [feature decision index](adr/README.md). Define the contract, write a failing example, implement the behavior, then run `npm run verify`. Verification uses a temporary database and needs no environment file.

| Path | Purpose |
| --- | --- |
| [src/client](src/client) | React screens, browser requests and styles |
| [src/contracts](src/contracts) | Request and response schemas and inferred types |
| [src/domain](src/domain) | Pure ledger calculations shared by browser and server |
| [src/server](src/server) | Nest service, access checks and SQL |
| [src/shared](src/shared) | Environment-independent app constants |
| [tests](tests) | Unit, contract and integration suites |
| [api](api), [public](public) | Vercel entry point and web assets |
| [prisma](prisma), [scripts](scripts) | Database definitions and explicit operational commands |
| [adr](adr), [docs](docs), [demo](demo) | Decisions, evolving proposals and the standalone mockup |

## Sign-in and invitations

- Choose **Continue with Google** for both signup and returning sign-in. Use the same Google account each time.
- **Already have a Nest from before Google sign-in?** On the original hostname, sign in with Google and choose **Restore my Nest** within five minutes, before creating or joining another Nest. Verify your old passkey once. If you are still signed into your old account, start in Settings.
- **Inviting a housemate?** From Housemates choose Invite housemate and copy the link. Send it privately. It expires after 48 hours or its first successful use. Replace invitation invalidates the previous link. Anyone with the link can claim that housemate’s place.
- **Joining?** Open the link in your browser and check the Nest and housemate names. Sign in or register to join. If already signed in, accept or switch accounts. Older codes still work through Join Nest. A localhost link works only on the same computer.
- Recover a linked Google account through Google. Sessions last 30 days and renew during the last week. See [ADR 2](adr/adr_002_google_only.md).

### Google configuration

Create a Google OAuth web client for the environment. Register the exact redirect URI including its trailing slash, such as `http://localhost:4390/` for offline testing or `https://hissanest.vercel.app/` for production. Configure the server with GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Sign-in is disabled unless both are set. For local Google testing run `npm run build` then `node --env-file=.env.local scripts/local.ts` without the hosted database flag. Use separate test credentials and verify the callback before enabling production.

## Local preview

Use Node 24 or 26. Run `npm ci` and `npm test`. For a signed-in preview, configure a test OAuth client as described above. Open http://localhost:4390 and select Continue with Google. Choose Home all month, then tap any days away. Unconfirmed dates remain unknown. The default start is the first day of the displayed month. India time and INR are assumed.

For hosted storage, copy `.env.example` to `.env.local` and set `PRISMA_CONNECTION_STRING`. Follow step 2 below for a new database. Run `npm start` and open http://localhost:4391. It fails closed if the hosted schema cannot be accessed. Run `npm run check:db` to verify it and exercise a rolled-back Nest and calendar write.

The local PGlite sandbox lives under .local-db. Keep this directory private. The local and hosted databases are independent. The hosted preview writes real records to Prisma.

The earlier mock dashboard is in demo/. To rebuild it use `cd demo && npm run --prefix .. build:demo`. It is separate from the new app.

## Continuous delivery

[Verify on GitHub Actions](https://github.com/sreedharreddyrahul/HissaNest/actions/workflows/ci.yml) runs `npm ci` and `npm run verify` on pull requests and pushes to main. Successful pushes to main deploy to [production](https://hissanest.vercel.app). To redeploy, choose **Run workflow** on main. See [ADR 3](adr/adr_003_delivery.md) for checks, token rotation and rollback.

## Private Vercel deployment checklist

1. Use a stable HTTPS production hostname for Google sign-in and legacy account restoration. Keep previews on separate test databases and domains. Do not expose production credentials to pull requests. Use the repository root as the project root, Node 24, npm ci, npm run build, output public. The api/stay.ts Node function is same-origin. Never expose the project root as static files.
2. Only for a new database. Back up the target and confirm the database identity privately. Review prisma/migrations/001_hissanest/migration.sql. From this directory run `node --env-file=.env.local scripts/install.ts --create-hissanest` once using a migration credential. This is an explicit, transactional schema creation, separate from builds. It refuses an existing hissanest schema. The SQL migration is authoritative. The Prisma model is a reference, not a command to run db push. The application uses pg with parameterized SQL and sets search_path inside each transaction.
3. [Prisma Postgres does not support custom database roles](https://www.prisma.io/docs/postgres/faq). Keep the database dedicated to HissaNest and enforce authorization on the server. Supply GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, PRISMA_CONNECTION_STRING and APP_ORIGIN (exact HTTPS origin without trailing slash) as private server environment variables scoped to the test project. Use a separate credential for deployment where available. Never expose these values to client bundles or logs.
4. Confirm that open registration is intended. Each Nest still requires a single-use invitation. Retain the old SIGNUP_CODE only for rollback to a previous build. Review access and account recovery before using sensitive real-world data.
5. Configure edge request limits before public launch, especially for POST /api/stay. Origin checks and the app's login challenge throttle alone cannot prevent quota exhaustion. Set usage alerts for both providers. Run tests and smoke-test sign-up, sign-in, invitations, calendar edits and sign-out on an isolated staging hostname. Check production logs for errors without logging credentials, cookies or request bodies.
6. Promote a tested build. Keep database changes additive so the previous app still runs. Check sign-in and reads. Revert to the prior deployment if needed. App rollback does not undo database changes. Monitor the application and database separately. Free plans may suspend requests under heavy use.

Configure a separate `CRON_SECRET` for each Vercel project before deployment. Daily cleanup keeps the current and previous calendar months of audit events in India time. See [ADR 13](adr/adr_013_audit_retention.md).

For recurring bills, commit [020](prisma/migrations/020_bill_kinds/migration.sql) before applying [021](prisma/migrations/021_bills/migration.sql). See [ADR 017](adr/adr_017_recurring_bills.md).
