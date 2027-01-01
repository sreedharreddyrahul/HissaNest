# ADR 024 — Runtime and loading safeguards

Accepted for Dev · 2027-01-01

## Context

Split JavaScript must load in local preview and recover after an interrupted release. A badge refresh should neither mutate the ledger nor hide a changed reminder.

## Decision

Serve hashed chunks locally and provide a manual reload on failed imports. Refresh the open tray in full, and use a shared Nest lock and a read-only count when closed. Only one listener refreshes each affected list after a successful save.

Keep OAuth client registrations independent of expiring credentials. Skip OAuth cleanup when MCP is absent. Grants, tickets and browser approval rules retain their lifetimes and checks.

## Contract and consequences

The [staff contract](../src/contracts/staff.ts) returns a nonnegative count for current residents only. A missed cron must not delay reminders. India calendar dates and existing salary and bill rules apply.

Set the ten-second statement timeout inside each transaction to support pooled database connections.

Migration 025 enables RLS. Apply 026 in the same transaction. A separate trusted server role must be explicitly selected by the migration operator. Policies grant no SQL privileges and must never target client roles. Owner deployments need no policy. Verify the serving role can access all required tables before commit.

## Verification

Exercise [retention](../tests/integration/retention.test.ts), [service](../tests/integration/service.test.ts), a restricted database role, and offline loading with a missing chunk. Retain both migrations on app rollback.
