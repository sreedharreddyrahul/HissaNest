# ADR 11 — Connected apps, reviewed actions and Nest history

**Proposed · 2026-12-24 · Implemented in Dev and production**

## Context

The original [MCP pilot](adr_004_mcp.md) used a single Inspector registration. People want several independent clients to use the same Nest, keep working after a ten-minute access token expires and show who changed a bill. [Ask Nest](adr_010_nest_chat.md) remains read-only.

## Decision

The app issues separate grants to public clients with S256 PKCE. Clients discover the registration endpoint from authorization server metadata. Exact callback matching supports explicit loopback ports and the exact ChatGPT and Claude hosted callbacks. Client labels are self-reported. Consent displays the client ID and destination and lets the user choose requested scopes and existing Nests. Each grant can be reduced or disconnected. Adding privileges or a new Nest requires fresh consent.

Access tokens last up to ten minutes. The user can allow renewal for up to 30 days from consent. The issuer stores token digests. Every refresh replaces both credentials and retires outstanding tickets. Reuse of a spent refresh token revokes that grant. Clients should serialize refresh requests. The refresh window never moves.

All external changes need a signed-in browser review. Trusted writes would allow an approved application to execute some actions without individual review. No grant enables this. Refresh permission only renews access. Invitation codes stay in the browser. New Nest membership never expands an existing grant.

## Contract and examples

The [catalogue](../docs/mcp-tools.md) covers all 39 tools. The API checks role, Nest, revision, original payer and current state when relevant. The same grant and idempotency key retrieve the same proposal. A different grant has a distinct retry namespace. Review compares the recomputed effects before committing a proposal and its receipt together.

| Given | When | Expected result |
| --- | --- | --- |
| Guest who paid an open bill | Edits or removes it in the app or approves an MCP change | The payer stays fixed and shares update atomically |
| Another payer or a finalized month | Edit or remove | No change |
| Admin changes a role | Switches between member and guest | Visibility changes on the next read. Existing shares stay fixed. Future common-bill calculations use the current role for active dates |
| Debtor recorded a payment | Reverses the record | Outstanding balance reopens. A credit already consumed in a later month prevents reversal. No money moves |
| App loses a scope | Attempts a pending change requiring it | Approval denied |

## Additional consent for reports and administration

The original three read permissions remain the defaults. Apps must request new consent for reports, audit metadata, budget reads, budget changes and Nestmate removal. No grant expands automatically. Removal checks outstanding amounts at proposal and approval. Budget reviews compare the current configuration, including defaults masked by overrides. The external history tool returns only selected Nest event metadata after applying existing visibility rules. Ask Nest does not receive these additional scopes.

## Audit and privacy

Database triggers record committed business row changes and grant lifecycle events in the same transaction. Events include time, actor, source, operation and redacted before and after values. The authenticated history API returns up to 40 entries per page. Settings no longer displays this log. One action can change multiple rows. Account and grant events are personal. Other people’s individual calendar days and invitation records are private. Guests get only their own permitted activity. Audit history begins at migration and survives disconnection. The [audit retention policy](adr_013_audit_retention.md) keeps the current and previous calendar months in India. Restoring a database backup also restores its history to that point.

Invitation hashes, photos, account subjects, session data, passkeys and OAuth credentials are excluded. Temporary protocol state, rejected requests, reads and client-side preferences are outside this business audit. The history has no app mutation endpoint. Database administrators retain database access.

## Rollout and verification

Apply 012, 013 and 014 in order after the existing pilot migrations. Keep each gateway paired with its own issuer, secret and database. The configured app origin selects a fixed resource and review URL. See the [environment guide](../docs/mcp-dev.md). For rollback, disable writes and restore compatible deployments. Retain history and invalidate grants before reverting to software with different authorization rules. The old role names have different semantics.

Run [MCP integration tests](../tests/integration/mcp.test.ts), [app tests](../tests/integration/service.test.ts), and the [smoke checks for each environment](../scripts/smoke-mcp-dev.mjs). Use a synthetic Nest for client sign-in checks. Never use a real payment to test reversal.
