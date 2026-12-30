# ADR 017 · Recurring bills

Accepted for dev

## Decision

Residents enter invoices manually. HissaNest records payments already made elsewhere. No provider lookup, automatic debit or payment credentials are involved.

An admin sets a first due date, cadence of 1, 2, 3, 6 or 12 months and an optional fixed amount. A missing amount means unknown. Occurrences snapshot the schedule and use the original due month as their identity even when a resident corrects the deadline. Add each interval to the original day in the IST calendar so short months clamp independently. Generate through next month on reads and daily reconciliation. Edits and archival preserve current, past, paid and manually edited occurrences.

A current resident may enter invoice details and record their own full payment. Review uses the payment date. The existing ledger splits it equally among residents including those away, excluding guests. Only expenses affect budgets, balances and settlements. A Nest lock, occurrence version, ledger revision and unique payment links guard retries and concurrent confirmations.

The payer or admin can associate an existing approved common expense with the same provider, category and amount, or remove its association. This is metadata only, including after finalization. Unlink before editing a linked expense. Payer deletion in an open month cascades to the link, reopening the invoice. No automatic matches or duplicate deletion.

The existing Alerts tray includes unpaid bills from three days before the deadline. Resolved reminders follow ADR 016. Paid invoices survive alert pruning. Guest requests are denied. Account references are masked by default in the UI. Audit triggers record operation metadata only. No bill-management methods or account details are added to MCP or Ask Nest.

## Rollout

Commit migration 020 before 021. Verify the catalogue and run the payment flow on dev. Roll back the app separately, retaining invoice history and expense links.
