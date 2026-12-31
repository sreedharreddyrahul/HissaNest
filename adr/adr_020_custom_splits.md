# ADR 020 — Custom expense splits

**Accepted for Dev · 2026-12-31**

## Context

The payer may owe a different share from others. Residents need the same choices when recording a purchase, recurring bill or staff payment.

## Decision

Default to equal. Allow positive whole share counts, percentages to two decimals and exact amounts. For percentage or amount, split the unassigned remainder equally among blank rows. Use largest fractional remainder then member ID for spare paise. Preserve the existing roster rules, including away residents and excluding guests on common expenses.

## Contract and examples

The [split contract](../src/contracts/split.ts) is optional on expense, billPay and staffPay and corresponding MCP previews and proposals. Values map participating member UUIDs to integer weights, basis points or paise. Omitted weights default to one. Never trust client totals. Keep the existing payer, review, date, lock and revision checks.

| Given | When | Expected result |
| --- | --- | --- |
| ₹100 shared by three | One amount is ₹40 | ₹40, ₹30, ₹30 |
| ₹100 shared by three | Weights 2,1,1 | ₹50, ₹25, ₹25 |
| Invalid totals, outsiders or zero shares | Submit | 400, no change |

## Alternatives and consequences

Persist the final paise in existing ExpenseShare rows. Unequal splits reopen as amounts. Exact values survive edits without introducing parallel settlement math or a migration. The original ratios are not stored. Use MANUAL for custom allocations. Allow these on matching common bill links per [ADR 017](adr_017_recurring_bills.md). Earlier clients assume equal splits on edit, so refresh before editing.

## Verification

See [unit](../tests/unit/splits.test.ts), [service](../tests/integration/service.test.ts) and [MCP](../tests/integration/mcp.test.ts) tests. Check participant selection, automatic balances, validation and editing on desktop and mobile.
