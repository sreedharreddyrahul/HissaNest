# ADR 023 — Rolling settlements

Accepted for Dev · 2026-12-31. Supersedes ADR 022 and the finalization and surplus rules of ADR 006 for new payments.

Admins choose the Nest method and opening day. The last day is default, shorter months clamp, and Open now is irreversible. Server dates use India time. Legacy finalized expenses stay immutable and payable. Open ledgers stay editable. The first payment or applied credit pins that month's method, even after reversal. A month also retains Simplified if switching to Direct would create a transfer involving a removed Nestmate who left with zero net balance.

Net approved shares less recorded payments by pair in Direct or by participant in Simplified. A direction can reverse. Retain receipt-backed instructions with applied plus pending as their total. Refresh projections in the same transaction as each ledger change under the Nest lock. Payment recording checks payer, window, recipient, revision and cap. No funds move. Old surplus remains consumable once by the same pair. Retire finalize and its MCP scope. Guest reads remain personal.

Apply 024 after 023 with old writes paused, then deploy app and gateway together. After rolling payments start, pause writes before rollback. Earlier clients cannot interpret rolling transfers. Verify receipt preservation, corrections, authorization, window boundaries and stale writes on disposable data.
