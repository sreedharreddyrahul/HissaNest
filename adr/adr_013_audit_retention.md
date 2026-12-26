# ADR 13 — Audit retention

**Proposed · 2026-12-25 · Change history**

## Context

[ADR 11](adr_011_connections_and_history.md) records business changes even after a connected app disconnects. Retaining before and after values indefinitely is unnecessary.

## Decision

Keep the current calendar month and the previous full calendar month in Asia/Kolkata. Apply the rule across all Nests and personal events. Only hissanest.audit_event expires. Business records and settlement history are unaffected.

## Contract and examples

[Vercel Cron](../vercel.json) schedules a daily GET to [the maintenance endpoint](../api/audit-retention.ts) at 19:00 UTC (00:30 IST the following day). Configure a unique CRON_SECRET for each project before deploying. Missing or incorrect bearer credentials return 401. The client cannot choose a date. [Cleanup](../src/server/retention.ts) uses the database clock and returns a deleted count.

On January 1, events before December 1 at 00:00 IST expire. The exact boundary is retained. A failed transaction rolls back. Older events can remain until the next successful run, which catches up automatically.

## Alternatives and consequences

A rolling 30 days would truncate the previous month. A daily job also handles inactive Nests. No migration is needed. Disabling the job prevents future deletion. Deleted events cannot be recovered by rolling back code. Backups follow separate retention rules. Run cleanup after restoring a backup.

## Verification

[Integration tests](../tests/integration/retention.test.ts) cover month boundaries, retries and leap years. Verify unauthorized requests fail, then compare the authorized deleted count against expired rows in Dev.
