# Connecting to HissaNest MCP

| Environment | Streamable HTTP endpoint | Manage access | Inspector client ID |
| --- | --- | --- | --- |
| Production | `https://hissanest-mcp.vercel.app/mcp` | [Connected apps](https://hissanest.vercel.app/connected-apps) | `hissanest-inspector` |
| Dev | `https://hissanest-mcp-dev.vercel.app/mcp` | [Dev connections](https://hissanest-dev.vercel.app/connected-apps) | `hissanest-inspector-dev` |

Use the endpoint and sign-in page from the same row. Register separately in each environment. Dev access and approvals never carry over to production. The walkthrough below uses Dev for testing.

## Connect an external application

Use Streamable HTTP at `https://hissanest-mcp-dev.vercel.app/mcp`. Use dynamic client registration, public client authentication (`none`), authorization code with S256 PKCE and a fresh state. Discover the issuer through the resource metadata returned in the 401 challenge. The client must reuse its exact registered redirect URI. Supported callbacks include the Claude remote callback `https://claude.ai/api/mcp/auth_callback` and HTTP loopback on localhost, 127.0.0.1 or [::1] with an explicit port above 1023, a simple path and no query or fragment.

For ChatGPT web, select OAuth and Dynamic Client Registration. The supported callback is exactly `https://chatgpt.com/connector_platform_oauth_redirect`. No manually supplied client ID or client secret is needed.

For Claude's hosted connector choose automatic registration. For Codex or Gemini CLI use an HTTP MCP connection with OAuth and a loopback callback. Check the requested permissions in the sign-in screen. Clients that omit scopes receive the three default read permissions. For expense proposals request `stays:read ledger:read expenses:write`. If a client requires a confidential secret, a different hosted callback or client metadata documents, this public client flow will not work.

App names are self-reported. Verify the app ID, callback and selected Nests. Write scopes and automatic renewal start unchecked. Choose renewal for rotating refresh tokens with a fixed 30-day deadline. Serialize refresh calls and replace the previous credentials on success. Reusing an old refresh token revokes the connection. Remove permissions or disconnect from [Connected apps](https://hissanest-dev.vercel.app/connected-apps). Reconnect to add scopes or Nests.

## Connect MCP Inspector

1. Start MCP Inspector locally with `npx @modelcontextprotocol/inspector`. Use the local UI on port 6274 and select Streamable HTTP.
2. Set the URL to `https://hissanest-mcp-dev.vercel.app/mcp`. Configure the pre-registered OAuth client ID `hissanest-inspector-dev`. Leave client secret blank. For the eleven default tools, request `stays:read ledger:read availability:read`.
3. Start OAuth from Inspector. The callback must be on localhost or 127.0.0.1 port 6274 under /oauth/callback or /oauth/callback/debug. Use the same machine for Inspector and the browser. Only approve a login you initiated.
4. Sign in to HissaNest dev with Google. Select at least one existing Nest and choose **Allow access**. If you have no Nest, create a test Nest in the dev app first and restart OAuth.
5. In Inspector, list the tools and call `list_stays` with `{}`. Pass a returned stayId and a month such as `2026-12-01` to `get_month_summary`. Check that only selected Nests appear. Amounts are INR paise.
6. Open [Connected apps](https://hissanest-dev.vercel.app/connected-apps) to disconnect. A subsequent call with the old token should return 401. Without renewal, sign in again after ten minutes.

## Read-only MCP resources

In production or Dev, open the Resources tab in MCP Inspector after connecting. Start with `hissanest://guide` and `hissanest://nests`. The [resource catalogue](mcp-resources.md) includes example URIs, month formats and permissions. Clients that only support tools can continue to use the existing tools.

## Tool permissions

The eleven default reads include split preview and merchant lookup. Additional reports, budget access and history require explicit consent. The rolling release has 31 reads including change status and 23 browser-reviewed proposals with all scopes. The 16 additional tools require fresh opt-in permissions. The [catalogue](mcp-tools.md) lists inputs and permissions.

Each call checks the current Nest role. Guests can preview, add, edit and remove their own open-month bills. They receive only involved expenses, personal balances and settlements, and the split participants with overlapping eligibility dates. Their calendar reads cover only themselves. Only an admin may invite people, change roles, or transfer admin. Opening schedules and payment methods are managed only in Nest settings.

## Reviewed writes

For all 54 tools, request `stays:read ledger:read availability:read expenses:write availability:write settlements:write expenses:delete members:write onboarding:write settlements:undo reports:read history:read budgets:read budgets:write members:remove bills:read bills:write staff:read staff:salary:read staff:salary:write staff:attendance:read staff:attendance:write alerts:read` when starting a fresh connection. Omitted scopes default to reads. Select only the Nests you need.

1. Read the current month and revision. Use `list_merchants` for the merchant ID and suggested kind. Amounts are integer INR paise.
2. Send one of the requests in the [catalogue](mcp-tools.md) with a fresh UUID idempotencyKey. Reuse it only for retries of the same request within this grant.
3. Open the returned reviewUrl in the same account. Check the Nest, month, people and amounts, then confirm or reject. The link alone never applies a change.
4. Poll `get_change_status` with changeId. Only APPLIED confirms a write. For STALE, read the month again and get a new review. After expiration or disconnect, reconcile against the ledger before making another request.

## Boundaries and verification

Consent parameters survive the Google round trip in tab session storage keyed by Google state. The server revalidates the registered callback, resource, scopes and Nest selection at approval. The dev issuer uses a private /oauth/exchange endpoint for service authentication. The only authorization server is `https://hissanest-dev.vercel.app`.

Install both lockfiles with `npm ci` and `npm ci --prefix mcp`. Run `npm run verify` for the application, disposable database integration test and SDK client. Run `node scripts/smoke-mcp-dev.mjs` for signed-out live checks. The SDK fixture uses synthetic data. Neither check signs into Google.

Dev deployment is manual. Apply [migration 002](../prisma/migrations/002_mcp/migration.sql) and [migration 011](../prisma/migrations/011_mcp_changes/migration.sql) once on the dev database alongside the app migrations, followed by 012_nest_roles, 013_history, 014_connections and 015_budgets. Resident tools require the existing app migrations through 024_rolling_settlements. Set MCP_WRITES_ENABLED=true on both dev projects to advertise and enable reviews. Remove the flag and redeploy both to return to read-only mode. The server has MCP_SERVICE_SECRET, a random 48-byte base64url value. The app has only its SHA-256 hex digest as MCP_SERVICE_VERIFIER. Both variables are sensitive. Deploy the app from the root to hissanest-dev and the standalone mcp directory to hissanest-mcp-dev with explicit isolated project links. Roll back the dev app and server independently. To disable issuance and tool exchange, remove the dev verifier and redeploy the dev app. Access tokens last at most ten minutes. Revoke renewable grants before a rollback.

## Production deployment

Deploy the standalone `mcp` directory to `hissanest-mcp` with `MCP_ENVIRONMENT=production`. Deploy the app through the main workflow to `hissanest`. Use a dedicated production gateway secret and its matching verifier in the app. Keep them separate from Dev. The same schema prerequisites and review flags apply. Run `node scripts/smoke-mcp-dev.mjs --production` to verify discovery and signed-out behavior. Test financial changes only in disposable environments.
