# ADR 018 — Recurring bill conflicts

**Accepted for dev · 2026-12-30**

## Context

Replacing a future invoice can reuse its version. A second schedule for the same connection can also produce a second payable invoice.

## Decision

Extend [ADR 017](adr_017_recurring_bills.md). Under the existing Nest write lock, compare active connections on both creation and edit. Use provider and trimmed, case-insensitive account reference, retaining leading zeros. Ignore spacing in account IDs. Include the entered provider name for Others electricity. Where there is no account reference, distinguish schedules by bill name. Allow different accounts and different Nests.

## Contract and examples

The [bill contract](../src/contracts/bills.ts) returns the parent schedule version with each invoice. Invoice changes, payments and link changes check both versions. Old requests without a schedule version can only act on the original schedule. A stale review returns 409 and requires a fresh review. A duplicate active schedule or an already paid connection in the same billing period returns 422 before any ledger change. Permissions and amounts in paise are unchanged.

## Alternatives and consequences

Preserve pre-existing schedules and expense links without destructive cleanup. For account-backed connections, suppress unpaid copies of a paid period until its payment is unlinked or deleted. All writers use the existing Nest lock, including on concurrent retries. No migration is required.

## Verification

Exercise competing writes, same-amount replacements, distinct connections and legacy duplicate payments in [service tests](../tests/integration/service.test.ts).
