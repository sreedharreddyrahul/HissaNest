---
name: hissanest-feature
description: >-
  Implements a HissaNest feature or bug fix using ADR 0's contract-first,
  test-first workflow. Use when adding or modifying business rules, API actions,
  permissions, persisted data, or UI flows in HissaNest.
---

# HissaNest Feature Workflow (ADR 0)

Follow these steps strictly in order:

1. **Check decisions**: Read `adr/README.md` and any related ADR (for example, `adr_006_settlements.md`, `adr_012_monthly_budgets.md`, `adr_015_nest_staff.md`, `adr_016_nest_alerts.md`, `adr_017_recurring_bills.md`). For new capabilities or behavior/permission/schema changes, add a new `adr/adr_<next-id>_<short_name>.md` from `adr/template.md` and update `adr/README.md`.
2. **Define the contract**: Update the relevant Zod v4 schema in `src/contracts/` (`nest.ts`, `staff.ts`, `bills.ts`, or `chat.ts`). Specify actor, scope, input, strict result shape, failure statuses, side effects, and retry/revision behavior. Keep `src/client/` importing **types only** from `src/contracts/`.
3. **Write a failing test first**:
   - Pure math, splits, date boundaries, or state transitions → `tests/unit/*.test.ts`
   - Wire validation, strict response schemas, or private field exclusion → `tests/contract/*.test.ts`
   - HTTP service, authorization, locking, or real SQL on PGlite → `tests/integration/*.test.ts`
   - Confirm the smallest targeted test fails for the intended reason before editing implementation code.
4. **Implement within strict boundaries**:
   - Pure logic in `src/domain/` (no SQL, HTTP, or React; money in integer INR paise; dates in `Asia/Kolkata`).
   - Auth, role checks (`ADMIN` / `MEMBER` / `GUEST`), Nest locking (`FOR UPDATE` / `FOR SHARE`), and parameterized SQL in `src/server/`.
   - React screens and browser API wrapper in `src/client/` (keep write-guarding in `src/client/api.ts`).
   - Keep Vercel handlers in `api/` thin.
5. **Verify**:
   - Run the targeted suite first (`npm run test:unit`, `npm run test:contract`, or `npm run test:integration`).
   - Run `npm run verify` before finishing to match CI (`typecheck`, all tests, app build, `check-styles.mjs`, demo build).
   - For UI changes, also inspect changed flows in a browser (desktop + narrow mobile, keyboard, and reduced motion when animations change).
