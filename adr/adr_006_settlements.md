# ADR 6 — Monthly partial payments

**Proposed · 2026-12-20**

The old debtor flag loses partial payments. Keep finalized instructions immutable and record self-reported payments per debtor and recipient. No money moves. Show the oldest outstanding finalized month by default and require a month on every write.

The [Nest contract](../src/contracts/nest.ts) adds recordPayment. A member submits the month revision, recipient, positive integer paise and an optional selection of their unpaid shares. Empty selections leave individual shares unassigned. Explicit selections must match the amount and fit the recipient’s remaining balance. Shares track the debtor’s clearance across the month because netting can redirect payment to another creditor. Reject invalid amounts (400), unauthorized debtors (403) and stale or duplicate submissions (409). The legacy settle action clears remaining instructions together.

At ₹600 of ₹700, show ₹100 pending. At full coverage every owing share clears automatically. An amount of ₹1,000 creates ₹300 credit from the following month, applied once to finalized debts to that recipient. Never infer a partial assignment by expense date or transfer credit to someone else.

Apply [migration 007](../prisma/migrations/007_settlements/migration.sql) before deploying. It preserves previous full settlements. Keep payment data and pause writes if reverting the app, since old builds ignore partial payments. See [service tests](../tests/integration/service.test.ts).
