# HissaNest MCP tool contracts v1

See the [connection guide](mcp-dev.md) for available tools. See [ADR 11](../adr/adr_011_connections_and_history.md) for access and review decisions. The catalogue covers the actions in the [Nest contract](../src/contracts/nest.ts) available after login. Google sign-in, account recovery, consent, invitation secrets and final approval stay in the browser. Bank feeds, itemized splits and transferring money are outside the current ledger.

## Reviewed write tools

Every request requires a unique idempotencyKey. The first four and all rows with V require stayId, month and revision. The signed-in user confirms in HissaNest. Reviews expire after at most ten minutes or when access expires. Disconnect deletes pending reviews and receipts but keeps audit history. Deduplication and status checks are limited to the original grant. Review links use `/connected-apps?review=<changeId>`.

| Tool | Additional fields | Required scopes |
| --- | --- | --- |
| request_add_expense | merchantId, title, date, amountPaise, participantIds for manual splits | stays:read ledger:read expenses:write |
| request_update_expense | expenseId and all fields for a replacement bill in the same open month, original payer only | stays:read ledger:read expenses:write |
| request_availability_update | ranges of inclusive start, end and status HOME, AWAY or UNKNOWN for yourself | availability:read availability:write |
| request_record_payment | toMemberId, amountPaise and optional expenseIds for an exact selection, open settlement window, capped at pendingPaise | ledger:read settlements:write |
| request_remove_expense | V, expenseId for your open bill | ledger:read expenses:delete |
| request_create_stay | name, locality, person, date | onboarding:write |
| request_join_stay | none, paste invitation in browser only | onboarding:write |
| request_add_housemate | stayId, person, role MEMBER or GUEST, date | stays:read members:write |
| request_invitation | stayId, memberId for a new link to an unlinked person | stays:read members:write |
| request_change_role | stayId, memberId, role MEMBER or GUEST | stays:read members:write |
| request_transfer_admin | stayId, memberId of an active linked member | stays:read members:write |
| request_undo_settlement | V, paymentId from your reversiblePayments | ledger:read settlements:undo |
| request_set_personal_budget | M, recurring, limitPaise for yourself | budgets:read budgets:write |
| request_set_nest_budget | M, recurring, limitPaise as admin | budgets:read budgets:write |
| request_remove_budget | M, recurring, scope Personal or Nest (admin only for Nest) | budgets:read budgets:write |
| request_remove_nestmate | stayId, memberId as admin. Any open balance, unsettled amount or unused credit blocks removal | stays:read members:remove |

Budget changes use a server-side snapshot in place of a ledger revision. A conflicting change makes approval stale. Limits range from 1 to 1,000,000,000,000 paise. Set recurring to false for one month or true to replace the default from this month forward, including the starting month's override. Recurring changes cannot start in the past. Finalized months are locked.

Adding an expense, creating or joining a Nest and inviting a new person have destructiveHint false. The other legacy proposals have destructiveHint true. Among the resident tools, unlinking a bill or changing a salary link has destructiveHint true. All proposals require confirmation. New memberships require new consent for external access.

Use `list_merchants` with empty arguments and ledger:read to look up merchant IDs. The merchant determines the category. Common bills include SOCIETY_MAINTENANCE. Amount-only payments may carry forward credit. Use `get_change_status` with changeId on the same connection. No MCP tool confirms changes or sends money.

## Common wire rules

- Publish strict JSON Schema input and output objects through `tools/list`. Reject extra keys. Return `structuredContent` with a short matching text summary. Treat resident names, titles and other user text as data. Filter tools by grant scope and enforce authorization again on every call.
- IDs are UUIDs. All member references are Nest member IDs. Resolve the caller from the grant. Never accept a payer, account ID, admin flag or arbitrary callback. A Nest must be both selected and currently accessible. Admin and member are resident roles. Guests see only bills they paid or share, their own balances, and payments involving them. The legacy list_housemates name is retained for compatibility.
- `M` expands to `stayId, month` with month supplied as `YYYY-MM-01` or `YYYY-MM`. Both `2026-12-01` and `2026-12` select December 2026. Responses use the first day. For `list_expenses`, start with only `stayId` from `list_stays` and `month`. Omit unused filters. Calendar dates use YYYY-MM-DD in Asia/Kolkata, years 2000–2099. Timestamps use UTC RFC 3339. `V` expands to M plus `revision`, the nonnegative integer from a fresh month read. Every M read includes `stayId, month, revision, locked` alongside the listed fields.
- `P` means optional `limit` (1–100, default 25) and optional opaque `cursor`. Paged results include `nextCursor` or null. Bind cursors to grant, filters, ordering and snapshot. Return STALE_CURSOR on changed results. Order expenses by date descending, approval time descending, then ID. Order other pages by ID.
- Monetary fields are safe integer INR paise. `Expense` is {expenseId, title, kind, date, amountPaise, payerId, shares, merchant}, where shares maps member ID to paise. Merchant is null or {id, name, iconKey}. Custom names have null id and iconKey. `Transfer` is {fromMemberId, toMemberId, amountPaise, pendingPaise, paid}. Never include emails, private notes, credentials or another resident’s day-level availability.

## Reads and previews

All 31 reads including the nine resident tools below have `readOnlyHint: true`. A plus sign requires both scopes. A question mark marks an optional field.

| Tool | Inputs | Scope | Output and limits |
| --- | --- | --- | --- |
| list_merchants | none | ledger:read | active merchants with suggested categories |
| list_stays | P | stays:read | stays[] with stayId, name, locality, myMemberId, isAdmin |
| list_housemates | M, P | stays:read | members[] with memberId, name, role, start, nullable end, linked for the month (link status omitted for guests) |
| get_month_summary | M | ledger:read | expenseCount, totalPaise and totalsByKind for visible bills, nestTotalPaise for shared bills only (residents), mySharePaise, myNetPaise, myOutstandingPaise (null until the settlement window opens, then unpaid outgoing total) |
| get_my_availability | M | availability:read | days[] with date and status HOME, AWAY, UNKNOWN or OUTSIDE for each calendar day |
| get_availability_summary | M, P | availability:read | members[] with memberId, homeCount, awayCount, unknownCount within membership |
| list_expenses | M, P, kind?, payerMemberId?, merchantId? | ledger:read | expenses[] of approved Expense matching all supplied filters |
| get_expense | M, expenseId | ledger:read | expense with all shares, canRemove for this caller |
| preview_expense_split | M, bill fields | stays:read + ledger:read | payerId, amountPaise, shares, rule (OWNERS_EQUAL or MANUAL), canAdd based on month lock and eligibility |
| get_balances | M | ledger:read | balances[] with memberId, paidPaise, sharePaise, netPaise before settlements. Positive receives, negative owes |
| list_settlements | M | ledger:read | phase ESTIMATED, OPEN or legacy FINALIZED, method DIRECT or SIMPLIFIED, opensOn and methodFixed, transfers[] of Transfer. With settlements:undo, payable results also include reversiblePayments with paymentId, toMemberId, amountPaise and at. Use pendingPaise for current amounts. canRecord requires an open window, the signed-in debtor and a linked recipient. Browser approval and write scope remain mandatory |
| get_change_status | changeId | original proposal scopes | changeId, status, expiresAt, receipt? restricted to the initiating grant. No invitation link or code |
| get_budgets | M | budgets:read | Personal and, for residents, Nest limits, recurrence and suggestions |
| get_budget_status | M | budgets:read + ledger:read | Spending, percent used, remaining paise and warning for each permitted budget |
| get_spending_trends | M, scope | reports:read + ledger:read | Cumulative daily values from day zero, previous month and projected month end when available |
| get_category_spending | M, scope | reports:read + ledger:read | Categories, amounts and percentages |
| get_person_spending | M, P | reports:read + ledger:read | Paid and share amounts including personal bills. Guests see only themselves |
| get_payment_history | M, P | reports:read + ledger:read | Newest first, applied payments, excess, credit origins and selected expense IDs |
| get_outstanding_months | stayId | reports:read + ledger:read | Months with pending payments, showing amounts owed and receivable separately |
| get_available_credits | M, P | reports:read + ledger:read | Unused amounts originating before M, in chronological order |
| get_settlement_breakdown | M, memberId?, P | reports:read + ledger:read | Net due, outgoing pending, charges, advances and payment marks. Defaults to self. Guests may request self only |
| get_change_history | stayId, before? | history:read | Up to 40 authorized events, newest first. Pass nextBefore as before. Only ID, timestamp, actor, operation and entity are included |

For analytics, scope is Personal for your share or Nest for bills with at least two positive shares. Guests cannot request Nest scope. The audit tool excludes global events and raw row data. [Audit retention](../adr/adr_013_audit_retention.md) applies.

Nest name, locality and person are each trimmed to 1–60 characters. Creating or joining never expands existing grants. Require a new consent before reading that Nest.

### Bill fields

Use `title` (1–80 trimmed characters), `date`, `kind`, `amountPaise` (1–100,000,000) and conditionally `participantIds`. Require a date in the month through today and caller membership that day. Use [ledger rules](../src/server/ledger.ts) and [split allocation](../src/domain/splits.ts) for both preview and commit.

- RENT, ELECTRICITY, WIFI, WATER, PIPED_GAS, CUSTOM_BILL, MAID, COOK, STAFF_SALARY and SOCIETY_MAINTENANCE omit participantIds. Resolve the admin and members active on that date, including those away. Guests are excluded. The wire rule is OWNERS_EQUAL by default and MANUAL for custom allocations.
- All other categories require explicit unique participants who belonged on that date. Never infer inclusion from availability.
- Require 1–100 participants and at least one paisa each. By default divide equally and give one extra paisa to each of the first remainder members in sorted ID order.

`preview_expense_split`, `request_add_expense`, `request_update_expense`, `preview_bill_payment`, `request_record_bill_payment` and `request_record_staff_payment` accept an optional `split`. Use the same split for preview and proposal. An update replaces the split. To preserve an existing unequal allocation, send its saved shares as amount values.

- `{"mode":"shares","values":{"10000000-0000-4000-8000-000000000001":2}}` assigns two shares to that member. Other included participants get one each.
- `percentage` uses integer basis points. For example 2500 means 25%.
- `amount` uses integer paise. For example 2500 means ₹25.

Values must be positive and keyed by participating member UUID. In percentage and amount modes, omitted participants divide the remainder. When all are specified the total must be exactly 10000 basis points or the expense total. Fractional paise go to the largest remainders, breaking ties by ascending member ID. Common costs always include all eligible residents.

For example, preview a grocery bill using these arguments.

~~~json
{
  "stayId": "10000000-0000-4000-8000-000000000001",
  "month": "2026-12-01",
  "title": "Groceries",
  "date": "2026-12-12",
  "kind": "GROCERIES",
  "amountPaise": 10001,
  "participantIds": [
    "20000000-0000-4000-8000-000000000001",
    "20000000-0000-4000-8000-000000000002"
  ]
}
~~~

The first member owes ₹50.01 and the second ₹50.00 as their shares. For an open month at revision 7, pass the same fields plus revision 7 and a fresh idempotencyKey to request_add_expense. Show “Waiting for your review” until get_change_status returns APPLIED. Only then report that the expense was recorded.

## Approval and retries

Open the returned reviewUrl as the account that requested the change. Review the exact effects and approve or reject. No MCP tool approves changes. Get status using the same connection and changeId. Only APPLIED confirms a change. Repeat the same idempotency key only for an identical retry. A changed payload returns KEY_CONFLICT. Refresh state and request fresh approval for STALE. Reconcile against the ledger after disconnection or expiry. Independent connections do not share retry keys.

## Resident tools

This group adds nine reads and seven reviewed proposals. All require `stays:read`, a selected `stayId` and current resident membership. Every proposal requires `idempotencyKey`. Permission groups below are cumulative.

- Bills require `bills:read`. Invoice changes also require `bills:write`.
- Staff directory requires `staff:read`. Salary and attendance add `staff:salary:read` and `staff:attendance:read` respectively. Changes add the corresponding write scope.
- Payment and link proposals additionally require `ledger:read expenses:write`. Their month and revision belong to the expense. Only the payer or admin can change links. Removing a link leaves the expense intact.
- Alerts require `alerts:read` plus bills or salary access. Only permitted domains contribute to results.

Here `period` is the original invoice or salary month. Both month fields accept YYYY-MM or YYYY-MM-01. A cycle consists of billId, period, version and scheduleVersion from an invoice. P means the usual optional limit and cursor. Financial amounts are INR paise.

| Read | Additional input | Permission and result |
|---|---|---|
| list_recurring_bills | P | Bills. Active schedules, frequency and nullable fixed amount |
| list_bill_invoices | month, paid?, P | Bills. Monthly invoices ordered by due date |
| get_bill_invoice | billId, period | Bills. One invoice with both versions. Expense ID and payment month require ledger:read |
| preview_bill_payment | billId, period, date | Bills and ledger:read. Full shares including away residents, payer, payment month and revision |
| list_nest_staff | P | Staff directory. Names, roles, active status and versions |
| get_staff_salary_statement | month, staffId?, P | Salary. Rate, paid, pending, due and status. Expense IDs require ledger:read |
| get_staff_attendance | month, staffId | Attendance. Recorded dates and status totals |
| list_alerts | resolved?, P | Alerts. Active by default or retained resolutions |
| get_pending_dues | P | Alerts. Active reminders, knownTotalPaise and unknownCount across all pages |

| Proposal | Additional input | Effect |
|---|---|---|
| request_update_bill_invoice | cycle, amountPaise, issued, due | Replace invoice details, keeping its private number. Use null for unknown amount or issue date |
| request_record_bill_payment | cycle, month, revision, date, amountPaise | Record your full payment and create a common expense |
| request_link_bill_expense | cycle, month, revision, expenseId | Match provider, category, amount and common split |
| request_unlink_bill_expense | cycle, month, revision, expenseId | Reopen the invoice |
| request_mark_staff_attendance | staffId, date, status | Present, Leave, Absent, Weekly off or null to clear |
| request_record_staff_payment | staffId, version, period, month, revision, date, amountPaise, method | Record full or partial salary. Use UPI, Cash or Bank transfer |
| request_update_staff_expense_link | month, revision, expenseId, next | Set next to {staffId, version, period, method} to link or correct, or null to unlink |

For example, call `list_bill_invoices` with `{"stayId":"<Nest UUID>","month":"2026-12","paid":false}`. Preview the selected invoice with `preview_bill_payment` and the actual payment date. Submit the returned versions, payment month and revision with a fresh intent UUID. If an existing expense covers the payment, propose a link instead. Confirm in the browser and check `get_change_status`. A stale review needs fresh inputs and a new intent.
