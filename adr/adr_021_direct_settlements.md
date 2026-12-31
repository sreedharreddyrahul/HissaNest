# ADR 021 — Direct and simplified settlement views

**Accepted for Dev · 2026-12-31**

## Context

A simplified transfer can go to someone who never paid for the debtor. People need to trace that difference to the expenses.

## Decision

Only the current Nest admin can enable direct balances for everyone in Settings. Keep simplified payment instructions visible in either mode. The Direct view offsets reciprocal shares between each pair of original payers and participants. Exclude the payer's own share and omit zero balances. Show contributing expense shares with their signs. Guests see only their pairs.

## Contract and examples

Apply migration 023 after 022 before deploying. Stay.showDirectBalances defaults to false. The monthly read includes the flag, and setSettlementView writes it under the Nest lock. If A owes B ₹500 and B owes A ₹200, show A → B ₹300 even if B also owes C. This is a comparison before credits and payments, including for finalized months. The summary, finalization, payment sheet, and history continue to use the simplified plan.

## Alternatives and consequences

Making the toggle change actual debts would invalidate receipts. Keeping it display-only preserves [ADR 006](adr_006_settlements.md).

## Verification

Check reciprocal shares, chains, guest visibility and paise in [unit tests](../tests/unit/ledger.test.ts). Compare mobile and desktop before and after synthetic payments.
