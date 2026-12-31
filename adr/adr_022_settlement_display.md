# ADR 022 — One settlement view per Nest

**Accepted for Dev · 2026-12-31**

## Decision

Supersedes [ADR 021](adr_021_direct_settlements.md) for presentation. Showing two sets of balances can suggest two payments. The admin selects Simplified or Direct in Settings for everyone using the existing showDirectBalances flag. Direct shows only pairwise expense balances and separate incoming and outgoing amounts before credits and receipts. Guests see only their pairs. Simplified shows the transfer plan and remaining amounts.

## Payment boundary

Both modes preserve actual payment history. Finalization, credits and payment recording still use the same plan. The payment sheet identifies the actual recipient, who can differ from the original payer. No migration or API change is needed.

## Verification

Check a three-person chain, reciprocal shares, guest isolation, persistence and partial payments in both modes. Confirm that switching modes never changes receipts.
