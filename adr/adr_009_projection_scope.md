# ADR 9 — Nest and personal spending projections

**Proposed · 2026-12-20**

The dashboard needs projections that reconcile with Nest total and Your share. Use the same scope for both months, the chart, forecast and breakdown. Nest counts bills with at least two positive shares once at full value. Personal counts only the signed-in member’s assigned paise, including solo expenses. Using the amount advanced by the payer would overstate that person’s spending.

The [trend calculations](../src/domain/trends.ts) use existing monthly reads. Switching views requires no new permissions or writes. Keep the scope while navigating to the breakdown and default to Nest on reload. Missing history must remain distinct from an empty month. See [trend tests](../tests/unit/trends.test.ts).
