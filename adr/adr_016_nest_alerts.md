# ADR 016 · Shared Nest alerts

Accepted for dev. Extends [Nest Staff](adr_015_nest_staff.md).

## Decision

The header bell replaces the dashboard salary reminder. Current residents, including the admin, share an Active and Resolved tray. The service checks current membership even when viewing an earlier month. Guests have no access. No manual dismissal, external notifications or new MCP scopes are included.

Migration 019 records a starting month on each staff profile using the India calendar. Existing staff start at rollout and new profiles start in their creation month or joining month, whichever is later. This avoids creating debt reminders for historical imports. Earlier salary statements remain available in Nest Staff.

One database row tracks each Nest, alert kind, reference and period. Salary alerts use the staff ID and salary month, so multiple roles and instalments share a single alert. The staff statement supplies the deadline, salary and balance. The alert stores lifecycle timestamps and due date. Amounts and names come from current records.

## Lifecycle

- Open on the due date with a positive balance, independent of the selected month. Unpaid periods carry forward indefinitely. Archived staff retain eligible periods through their last month.
- Partial payment reduces the balance. Full payment resolves an active row. Advance payments that never became due produce no alert. Corrections can reopen a row. A postponed deadline removes a premature reminder.
- Keep resolutions from the current and previous India calendar months. Pruning affects only alert records. A paid period without a row stays absent.
- Recording a payment uses the existing salary review, duplicate check and expense permissions. It never initiates a transfer.

## Operations

Reconcile within the Nest write lock after relevant changes, on authenticated tray reads, and in the existing protected daily retention job at 00:30 IST. Each Nest gets its own job transaction. Visible clients refresh on focus, opening the tray, local changes and once per minute. Reconciliation on read covers a missed scheduled run. Cost grows with staff and elapsed salary months. Monitor job duration and read latency before expanding to other alert kinds.

Apply 019 before the server release. A rollback can leave the additive table and column in place. No existing payments, expenses or salary amounts are rewritten.
