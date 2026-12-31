# Proposed MCP deployment plan

[ADR 4](../adr/adr_004_mcp.md) defines trust boundaries. The [tool contracts](mcp-tools.md) define permissions. See the [deployed dev pilot](mcp-dev.md) for current routes and settings. The full target configuration and release jobs below remain proposals.

## Environment map

| Setting | Development | Production |
| --- | --- | --- |
| Git branch | dev | main |
| Existing app project | hissanest-dev | hissanest |
| App origin and OAuth issuer | https://hissanest-dev.vercel.app | https://hissanest.vercel.app |
| New MCP Vercel project | hissanest-mcp-dev | hissanest-mcp |
| Canonical MCP resource | https://hissanest-mcp-dev.vercel.app/mcp | https://hissanest-mcp.vercel.app/mcp |
| GitHub environment for MCP | mcp-development | mcp-production |
| App database | Dev only | Production only |

Reserve both project domains in the intended Vercel team. Verify DNS, TLS, issuer and resource values before client registration. If a name is unavailable, update every registered resource and test fixture together. Each project uses its own stable production alias. Vercel preview URLs must never receive live grants or secrets.

## Service layout

Build a standalone Node function project under `mcp/` with a locked dependency tree, its own Vercel configuration and shared contract schemas generated from the same commit. Deploy only this directory from a clean CI checkout. Do not relink the repository root. Exclude browser assets, database code, local env files and app project metadata. Keep both MCP deployments on the same contract version as their matching app or a documented backward-compatible version.

| Surface | Route | Expected behavior |
| --- | --- | --- |
| MCP | GET /healthz | Minimal liveness and contract version. No credentials, user data or dependency diagnostics |
| MCP | GET /.well-known/oauth-protected-resource/mcp | Public metadata with canonical resource and matching issuer |
| MCP | POST /mcp | Stateless Streamable HTTP via rewrite to Node handler. Support initialize, initialized notification, ping, tools/list and tools/call. No session affinity or background jobs |
| MCP | GET and DELETE /mcp | 405 with Allow header in this stateless JSON-only design |
| App | GET /.well-known/oauth-authorization-server | Advertise authorization, token, revocation endpoints, supported scopes and S256 |
| App | GET /oauth/authorize, POST /oauth/consent | Registered clients, existing Google session, explicit grant |
| App | POST /oauth/token, POST /oauth/revoke | Code exchange, optional refresh, authenticated service exchange and revocation |
| App | POST /api/internal/mcp/v1 | Require service authentication and one-use ticket. Accept only the allowlisted tool and matching arguments |
| App | GET and POST /connected-apps/review/{changeId} | Browser session review and explicit decision. Support direct page refresh |

Authenticate discovery of tools as well as execution. Exchange a ticket scoped to discovery for tools/list and validate the grant for protocol requests. Verify the advertised host against fixed configuration. Restrict Origin when present to approved browser origins, support native callers without Origin, and never use cookies for MCP authentication. Enforce protocol and content-type checks, a 64 KiB request limit and bounded result sizes. Reject redirects on internal calls. Disable caching on authenticated responses. Check deployment protection permits discovery and OAuth for intended clients without sharing bypass tokens.

## Configuration and records

- Set MCP_ENV, MCP_RESOURCE and MCP_ISSUER explicitly on both sides. Pin the environment tuple above and fail closed if mismatched. Restrict app and MCP service calls to the intended canonical hosts. Never derive the issuer from caller headers.
- Give each server a distinct MCP_SERVICE_CLIENT_ID and MCP_SERVICE_CLIENT_SECRET. Store the secret only in that MCP runtime and its verifier in the matching issuer. Rotate independently with a short overlap. Keep Google credentials, session keys and database access exclusively on the app side.
- Maintain separate client registries, exact callback allowlists and grant stores. Start with a single pre-registered client that supports this OAuth flow. Clients requiring dynamic registration need a separate review before onboarding.
- Default the app’s MCP_ENABLED and MCP_WRITES_ENABLED switches off. Gate proposals and confirmations with the write switch. Keep revocation accessible during shutdown. Keep dev fixtures synthetic.
- Add reviewed, additive app migrations for clients, grants and selected Nests, authorization requests, hashed codes and tokens, refresh families, tickets, changes, receipts and audit events. Index expiry and enforce unique token hashes and (grant, idempotencyKey). Use transactional single-use consumption. Schedule expiry cleanup independently of request handling. Enforce expiration at read time.
- Apply shared rate limits by client, grant and IP. Monitor error rates, latency, rejected exchanges, stale reviews and duplicate attempts. Log correlation ID, environment, tool, result and timing. Redact authorization headers, request bodies, review links, invite codes and OAuth query strings from logs and traces.

## Release gates

Extend [Verify](../.github/workflows/ci.yml) following [ADR 3](../adr/adr_003_delivery.md). The current workflow covers production app delivery. Add dev app delivery and both MCP jobs explicitly.

1. Verify every pull request without deployment secrets. Run the existing app checks plus schema, authorization, ledger parity and SDK interoperability tests. Build the isolated MCP directory and check its deployment manifest for accidental app files.
2. Allow deployments only from the canonical repo on push or manual dispatch of the matching branch. Restrict GitHub environments by branch. Serialize each environment’s app and MCP releases, reject stale SHAs before each deploy and disable duplicate Vercel Git deployments.
3. Keep the existing app production token separate. Use a dedicated dev app credential and one project-scoped VERCEL_TOKEN per MCP GitHub environment. Pin the CLI as in Verify. From the MCP build directory target the fixed project with `vercel deploy --prod --yes --project <project> --scope splits-tracker` and the matching token. Here --prod promotes within that specific project, including the dev project.
4. Apply database migrations separately after review. Release the matching app first with MCP disabled. Verify existing sign-in and Nest access. Deploy the matching MCP project from the same SHA, verify discovery and enable read access for the test client. Enable reviewed changes only after read checks pass.
5. Validate dev before promoting to main. In production run anonymous smoke checks and a consented read-only check with a designated test account. Leave live financial data untouched during release verification.

## Acceptance and rollback

| Check | Pass condition |
| --- | --- |
| Transport | Anonymous POST returns 401 and correct metadata. A real client completes Google login, consent, initialization and tool discovery |
| Isolation | Wrong resource, expired token, replayed ticket, wrong service credential and mismatched arguments fail before business execution. Use synthetic credentials for cross-environment tests |
| Privacy | Two residents and two Nests prove scope filtering, private dates, payer-only removal and admin-only actions. Disconnect blocks further reads and pending approval |
| Ledger | Compare app and tools for a remainder split, away owner, invalid participant, month boundary in India, unlinked debtor, settlement window opening and all-outgoing settlement |
| Concurrency | Duplicate submits produce one receipt. A changed roster, revision or transfer state invalidates the relevant preview. Link previews and wrong-account visits cannot mutate |
| Failure | App outage returns bounded errors with no fallback to the other environment. Exercise rollback in dev |

If a release fails, disable writes and invalidate pending reviews in the affected environment. Disable access and revoke affected grants for authorization failures. Restore the previous compatible MCP deployment, then the matching app if needed. Keep additive schema changes in place and review any database repair independently. Reconcile receipts before retrying interrupted actions. Repeat smoke checks before reopening access.

Hosting guidance follows [Vercel MCP hosting](https://vercel.com/docs/mcp/build) and the [MCP authorization specification](https://modelcontextprotocol.io/specification/latest/basic/authorization).
