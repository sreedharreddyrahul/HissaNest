# Testing the HissaNest dev MCP server

The reviewed-write pilot is deployed in the separate `hissanest-mcp-dev` Vercel project. The Google login and consent pages run on the existing `hissanest-dev` app. There is no production MCP access.

## Connect MCP Inspector

1. Start MCP Inspector locally with `npx @modelcontextprotocol/inspector`. Use the local UI on port 6274 and select Streamable HTTP.
2. Set the URL to `https://hissanest-mcp-dev.vercel.app/mcp`. Configure the pre-registered OAuth client ID `hissanest-inspector-dev`. Leave client secret blank. For the ten read tools, request `stays:read ledger:read availability:read`.
3. Start OAuth from Inspector. The callback must be on localhost or 127.0.0.1 port 6274 under /oauth/callback or /oauth/callback/debug. Use the same machine for Inspector and the browser. Only approve a login you initiated.
4. Sign in to HissaNest dev with Google. Select at least one existing Nest and choose **Allow access**. If you have no Nest, create a test Nest in the dev app first and restart OAuth.
5. In Inspector, list the tools and call `list_stays` with `{}`. Pass a returned stayId and a month such as `2026-12-01` to `get_month_summary`. Check that only selected Nests appear. Amounts are INR paise.
6. Open [Connected apps](https://hissanest-dev.vercel.app/connected-apps) to disconnect. A subsequent call with the old token should return 401. Access expires after ten minutes and requires a new authorization.

## Reviewed writes

For all 16 tools, request `stays:read ledger:read availability:read expenses:write availability:write settlements:write` when starting a fresh connection. Omitted scopes default to reads. Select only the Nests you need.

1. Read the current month and revision. Use `list_merchants` for the merchant ID and suggested kind. Amounts are integer INR paise.
2. Send one of the four requests in the [catalogue](mcp-tools.md) with a fresh UUID idempotencyKey. Reuse it only for retries of the same request within this grant.
3. Open the returned reviewUrl in the same account. Check the Nest, month, people and amounts, then confirm or reject. The link alone never applies a change.
4. Poll `get_change_status` with changeId. Only APPLIED confirms a write. For STALE, read the month again and get a new review. After expiration or disconnect, reconcile against the ledger before making another request.

## Boundaries and verification

Refresh tokens, additional clients and production rollout remain future work. Consent parameters survive the Google round trip in tab session storage keyed by Google state. The server revalidates the registered callback, resource, scopes and Nest selection at approval. The dev issuer uses a private /oauth/exchange endpoint for service authentication. The only authorization server is `https://hissanest-dev.vercel.app`.

Install both lockfiles with `npm ci` and `npm ci --prefix mcp`. Run `npm run verify` for the application, disposable database integration test and SDK client. Run `node scripts/smoke-mcp-dev.mjs` for signed-out live checks. The SDK fixture uses synthetic data. Neither check signs into Google.

Dev deployment is manual. Apply [migration 002](../prisma/migrations/002_mcp/migration.sql) and [migration 011](../prisma/migrations/011_mcp_changes/migration.sql) once on the dev database alongside the app migrations. Set MCP_WRITES_ENABLED=true on both dev projects to advertise and enable reviews. Remove the flag and redeploy both to return to read-only mode. The server has MCP_SERVICE_SECRET, a random 48-byte base64url value. The app has only its SHA-256 hex digest as MCP_SERVICE_VERIFIER. Both variables are sensitive. Deploy the app from the root to hissanest-dev and the standalone mcp directory to hissanest-mcp-dev with explicit isolated project links. Roll back the dev app and server independently. To disable issuance and tool exchange, remove the dev verifier and redeploy the dev app. Existing grants expire in at most ten minutes.
