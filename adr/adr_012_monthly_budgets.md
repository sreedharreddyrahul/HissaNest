# ADR 12 — Monthly Nest and personal budgets

**Proposed · 2026-12-25 · Implemented in dev**

## Context

Residents need to see how shared bills affect the Nest limit and their own spending. A person can pay an entire bill while owing only one share. Budgets follow the spending definitions in [ADR 9](adr_009_projection_scope.md) and stay separate from [settlements](adr_006_settlements.md).

## Decision

- Only the admin can set the Nest limit. Residents, including the admin, can see it. Count a bill once at full value when at least two people have positive shares.
- Anyone, including a guest, can set a private limit per Nest. Count only their own shares, including solo expenses. Only the owner can read their personal limit and its [change history](adr_011_connections_and_history.md). Guests cannot see Nest limits or their history.
- Use calendar months in India. A recurring setting takes effect from the selected month until the next recurring setting. A one-month override takes priority. Saving a recurring setting replaces any override for its starting month. No unused amount carries forward.
- Dashboard meters warn at 80% and 100%, distinguish overspending from reaching the limit, and show projected overruns separately. Review split previews increases at or above 80%, subtracting the original contribution on edits. Warnings never block saving. Payments and credits do not affect spending.

## Contract and examples

Both actions use the authenticated [POST /api/stay contract](../src/contracts/nest.ts). The [service](../src/server/service.ts) derives the member from the session.

- `getBudgets` takes `stay` and `month` (YYYY-MM-01). It returns `Personal` and, for residents, `Nest`. Each contains `limitPaise`, `recurring` and `suggestedPaise`. A null limit means disabled or unset. Suggest the rounded average only when all three preceding completed months have spending in that scope. Suggestions never set a limit automatically.
- `setBudget` adds `scope` (`Nest` or `Personal`), `recurring` and `limitPaise` (1 to 1,000,000,000,000 integer paise, or null to disable). It returns the updated budgets. The [write](../src/server/budgets.ts) and audit events commit together without changing the ledger revision. The latest write wins. After an uncertain response, reread before retrying to avoid overwriting a newer setting.

| Given | When | Expected result |
| --- | --- | --- |
| Three equal shares | Someone records a ₹3,000 bill | Nest usage rises ₹3,000 and each participant’s usage rises ₹1,000 |
| ₹5,000 recurring limit | February alone is disabled | March returns to ₹5,000 unless another setting applies |
| Missing session or unauthorized scope | A caller requests access | 401 or 403 respectively, with no change |
| Invalid amount or a recurring change starting in a past month | A caller saves | 400, with no change |
| Finalized month | A caller changes its limit | 409, with no change |

## Alternatives and consequences

Blocking over-budget expenses could leave real bills out of settlement. Storing consumption counters would require reconciling edits and deletions. Instead, derive usage from the current ledger on refresh. External budget tools and push notifications remain outside this release.

Apply [migration 015](../prisma/migrations/015_budgets/migration.sql) after roles and history. No backfill is needed. For rollback, preserve the table and keep personal budget events private. An older server without the budget history filter could expose private limits to other residents. Retain the filter or exclude all budget events before reverting.

## Verification

Run `npm run verify`. [Unit tests](../tests/unit/budgets.test.ts) cover paise thresholds and edited splits. [Service tests](../tests/integration/service.test.ts) cover permissions, history privacy, suggestions, admin transfers, overrides and finalized months. Check both dashboard scopes, mobile layout and guest visibility with synthetic accounts. Save, edit and delete an over-budget bill and confirm the meters reconcile with the ledger.
