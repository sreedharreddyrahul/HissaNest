# ADR 4 — HissaNest MCP servers on Vercel

**Proposed · 2026-12-19 · Connected apps**

## Context

A resident should be able to ask a connected assistant how much they owe, mark a trip or prepare a shared bill. The same permissions and rounding rules must apply in the browser and in an assistant. Dev data, grants and deployment credentials must be isolated from production.

## Decision

Use one codebase and two independent, stateless Vercel MCP projects. Keep identity, membership, consent, approval and financial writes in the corresponding HissaNest application. The MCP service has no database URL. See the [tool catalogue](../docs/mcp-tools.md) and [deployment plan](../docs/mcp-deployment.md).

| Environment | Proposed MCP resource | Existing app and OAuth issuer | Data |
| --- | --- | --- | --- |
| Dev | `https://hissanest-mcp-dev.vercel.app/mcp` | `https://hissanest-dev.vercel.app` | Dev Prisma Postgres |
| Production | `https://hissanest-mcp.vercel.app/mcp` | `https://hissanest.vercel.app` | Production Prisma Postgres |

The [dev reviewed-write pilot](../docs/mcp-dev.md) uses the dev resource above. Production is proposed and requires a separate rollout.

~~~mermaid
sequenceDiagram
    participant C as MCP client
    participant M as MCP server
    participant A as Matching HissaNest app
    participant U as Resident in browser
    C->>M: POST /mcp
    M-->>C: 401 with protected resource metadata
    C->>A: Open authorization with PKCE and resource
    A->>U: Google sign-in, select Nests and permissions
    U->>A: Grant access to this client
    A-->>C: Redirect to registered callback with one-use code
    C->>A: Exchange code with verifier and resource
    A-->>C: Access token bound to this MCP resource
    C->>M: Call tool with bearer token
    M->>A: Exchange for one-use internal operation ticket
    M->>A: Execute approved read or create proposal
    A-->>M: Validated result or review link
    M-->>C: Structured tool response
    opt Proposed change
      U->>A: Review and confirm in HissaNest
      A->>A: Recheck permissions and commit atomically
      C->>M: get_change_status
      M-->>C: Applied, rejected, expired or stale
    end
~~~

## Authentication and authorization

1. Use the official TypeScript MCP SDK with Streamable HTTP. Serve protected resource metadata at `/.well-known/oauth-protected-resource/mcp`, including the exact resource and a single matching issuer. Challenge unauthenticated requests with `WWW-Authenticate: Bearer resource_metadata="…"`. Publish authorization server metadata on the app at `/.well-known/oauth-authorization-server`. Support discovery and pre-registered clients with exact callbacks first. Validate the client IDs and callbacks for each intended assistant in dev before enabling it.
2. Use a maintained OAuth 2.1 authorization server library with durable Postgres storage. Require authorization code, S256 PKCE, state verification by the client and an exact resource on authorization and token requests. Use the existing [Google sign-in](adr_002_google_only.md) on the app. Persist the pending authorization server-side across the Google redirect. Resume through an opaque handle bound to that browser. Preserve the existing web login and invitation flow.
3. Show the client, environment, requested scopes, selected Nests and write policy on consent. Default to reads. Bind each grant to one HissaNest account, client, resource, permitted Nest IDs and scopes. New memberships require fresh consent. Support account-level creation and joining only through explicit onboarding consent. Reject arbitrary callback URLs, scope escalation and cross-environment tokens.
4. Proposed lifetimes are 60 seconds for a single-use authorization code, 10 minutes for an opaque access token and 30 days maximum for an optional rotating refresh token. Hash opaque values at rest. Bind refresh families to client and resource. Revoke the family on reuse. Settings → Connected apps shows the client, Nests, scopes and last use. Disconnect revokes tokens, pending proposals and tickets immediately. Implement token revocation on the issuer.
5. The MCP server authenticates to the matching issuer using a separate confidential service identity. Use a token exchange at the issuer to validate the external token and issue a 30-second opaque ticket restricted to the internal tool API, grant, tool and canonical argument digest. Consume it once. An internal service credential alone conveys no user permissions. Never send the incoming bearer token to a downstream business API. Never accept Google tokens, browser cookies or user-supplied account IDs at the MCP endpoint.
6. Extract account-authorized actions from [service.ts](../src/server/service.ts) into a shared application service. Browser session middleware and internal ticket middleware resolve the same actor independently. Keep browser origin, cookie and CSRF checks intact. Enforce current membership, role, payer, selected Nest, scope and month state inside the application transaction for every action. Project narrow results before sending them to the MCP server.

## Contract and examples

| Given | When | Expected result |
| --- | --- | --- |
| Consent to one Nest | Client lists Nests | Only that Nest, even when the user belongs to others |
| A resident asks about a housemate | Availability is read | Counts only, including unknown days within membership |
| An approved expense draft | Another client changed the month | Mark stale and show the new preview before approval |
| Valid dev credential | Sent to production | HTTP 401 before a tool runs |
| An approved settlement | A retry follows a timeout | Return the original receipt with no second mutation |

## Alternatives and consequences

A shared API key cannot represent household permissions. Direct database access from MCP would duplicate access checks and increase secret exposure. The chosen design adds an issuer and one extra exchange per call. It keeps the existing application authoritative and allows independent MCP rollback. A hosted OAuth provider is an alternative if it supports the same Google identity, resource binding and revocation requirements.

## Verification

Use [ADR 0](adr_000_engineering_standards.md) for contract and integration tests, [ADR 3](adr_003_delivery.md) for release controls and the [rollout gates](../docs/mcp-deployment.md) for environment checks. The [integration test](../tests/integration/mcp.test.ts) covers the dev subset. The dev pilot supports reviewed expense creation and edits, availability updates and recording payments. Production remains proposed.

References: [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization), [Vercel MCP hosting](https://vercel.com/docs/mcp/build), [OAuth token exchange](https://www.rfc-editor.org/rfc/rfc8693).
