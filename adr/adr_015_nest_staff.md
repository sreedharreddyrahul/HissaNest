# ADR 015 — Nest Staff and salary accounting

**Accepted · 2026-12-28 · Nest Staff**

## Context

A Nest can employ several people for the same work. One person can also perform several duties for a single monthly salary. Staff have no sign-in, membership, expense shares or settlement balances.

## Decision

Keep one profile per person in each Nest with a list of roles. Only the current admin manages profiles and salary revisions. Current residents, including the admin, can view staff, mark attendance and record their own payments. Guests have no staff access. Authorize against current membership in India on every request, independent of the displayed month. Photos use the existing thumbnail pipeline. Profile data and notes stay out of expense titles, Ask Nest, MCP and audit snapshots.

## Contract and examples

The [staff contract](../src/contracts/staff.ts) extends the authenticated app API. Read profiles with staffList and monthly reminders with staffDue. Use staffAdd, staffEdit, staffRevise, staffArchive, staffMark and staffPay for changes. Stale versions, changed splits or outstanding amounts and closed expense months return 409. Refresh and review before retrying.

- Store integer paise. A monthly rate applies from its effective month until superseded. First and last month adjustments replace the rate only in that month. An unspecified adjustment means full salary. Attendance has no monetary effect.
- Monthly reminders show unpaid amounts due by today in the selected salary month. Due dates clamp to the last calendar day and never precede joining. Revisions begin in the current or a future month. Archiving preserves all linked payments and stops accrual after the last working month.
- Only record money already paid. On confirmation, lock the Nest and recheck the quoted balance, staff version and ledger revision. Create one expense and one payment link in the same transaction. A January salary paid in February reduces January's outstanding salary and appears in February's open ledger. The caller is the payer.
- Use Cook or Maid for the matching single role, Staff salary for other combinations. Split equally among residents on the actual payment date, including absent residents. The existing ledger determines paise remainders, budget totals and settlements.
- Payment history reads amounts and dates from linked expenses. Payer edits preserve category and cannot exceed outstanding salary. Deletion cascades to the link. Standalone expenses have no inferred staff identity. Never auto-link existing bills.

## Unified entry and historical linking · 2026-12-29

Expenses and Nest Staff share staffPay. Add expense presents a single Staff salary choice, with cooking and cleaning aliases. New payments require a staff profile. Generic expense creation and MCP change proposals reject these three salary categories. Historical category filters and payer edits remain supported.

- Only current residents can read staffLinks. Keep staff identity separate from ledger responses exposed to guests and connected tools.
- The payer or admin can use staffLink to attach, correct or clear one association. Check the expected link, expense revision, target profile version, salary month and remaining amount under the Nest lock. A finalized bill may be associated because the operation leaves all ledger and settlement data intact.
- Show same-payer, same-amount salary bills in the payment month for review before recording another payment. Similarity alone never merges, deletes or links expenses. Only the payer can remove an eligible open-month bill.

## Alternatives and consequences

Creating a membership per employee would expose private Nest data. Creating one salary per role would double-count combined pay. Retain only metadata for staff audit events under the existing retention policy.

Apply migration 017 and commit before 018 uses the new PostgreSQL enum value. If rolling back, retain the tables and deploy a compatible build that recognizes STAFF_SALARY. Avoid deleting salary links or financial records.

## Verification

Use the integration suite for role isolation, partial payments, conflicting writes, reversals, finalization and archiving. Check month boundaries and rate precedence in the staff unit tests. Browser tests use a synthetic Nest.
