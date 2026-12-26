# HissaNest MCP tool contracts v1

See the [connection guide](mcp-dev.md) for available tools. See [ADR 11](../adr/adr_011_connections_and_history.md) for access and review decisions. The catalogue covers the actions in the [Nest contract](../src/contracts/nest.ts) available after login. Google sign-in, account recovery, consent, invitation secrets and final approval stay in the browser. Bank feeds, itemized splits, weighted shares, transferring money are outside the current ledger.

## Reviewed write tools

Every request requires a unique idempotencyKey. The first four and all rows with V require stayId, month and revision. The signed-in user confirms in HissaNest. Reviews expire after at most ten minutes or when access expires. Disconnect deletes pending reviews and receipts but keeps audit history. Deduplication and status checks are limited to the original grant. Review links use `/connected-apps?review=<changeId>`.

| Tool | Additional fields | Required scopes |
| --- | --- | --- |
| request_add_expense | merchantId, title, date, amountPaise, participantIds for manual splits | stays:read ledger:read expenses:write |
| request_update_expense | expenseId and all fields for a replacement bill in the same open month, original payer only | stays:read ledger:read expenses:write |
| request_availability_update | ranges of inclusive start, end and status HOME, AWAY or UNKNOWN for yourself | availability:read availability:write |
| request_record_payment | toMemberId, amountPaise and optional expenseIds for an exact selection, finalized month only | ledger:read settlements:write |
| request_remove_expense | V, expenseId for your open bill | ledger:read expenses:delete |
| request_create_stay | name, locality, person, date | onboarding:write |
| request_join_stay | none, paste invitation in browser only | onboarding:write |
| request_add_housemate | stayId, person, role MEMBER or GUEST, date | stays:read members:write |
| request_invitation | stayId, memberId for a new link to an unlinked person | stays:read members:write |
| request_change_role | stayId, memberId, role MEMBER or GUEST | stays:read members:write |
| request_transfer_admin | stayId, memberId of an active linked member | stays:read members:write |
| request_finalize_month | V, admin only from the last day of the month | stays:read ledger:read months:finalize |
| request_undo_settlement | V, paymentId from your reversiblePayments | ledger:read settlements:undo |
| request_set_personal_budget | M, recurring, limitPaise for yourself | budgets:read budgets:write |
| request_set_nest_budget | M, recurring, limitPaise as admin | budgets:read budgets:write |
| request_remove_budget | M, recurring, scope Personal or Nest (admin only for Nest) | budgets:read budgets:write |
| request_remove_nestmate | stayId, memberId as admin. Any open balance, unsettled amount or unused credit blocks removal | stays:read members:remove |

Budget changes use a server-side snapshot in place of a ledger revision. A conflicting change makes approval stale. Limits range from 1 to 1,000,000,000,000 paise. Set recurring to false for one month or true to replace the default from this month forward, including the starting month's override. Recurring changes cannot start in the past. Finalized months are locked.

Adding an expense, creating or joining a Nest and inviting a new person have destructiveHint false. All other proposals have destructiveHint true. All proposals require confirmation. New memberships require new consent for external access.

Use `list_merchants` with empty arguments and ledger:read to look up merchant IDs. The merchant determines the category. Common bills include SOCIETY_MAINTENANCE. Amount-only payments may carry forward credit. Use `get_change_status` with changeId on the same connection. No MCP tool confirms changes or sends money.

## Common wire rules

- Publish strict JSON Schema input and output objects through `tools/list`. Reject extra keys. Return `structuredContent` with a short matching text summary. Treat resident names, titles and other user text as data. Filter tools by grant scope and enforce authorization again on every call.
- IDs are UUIDs. All member references are Nest member IDs. Resolve the caller from the grant. Never accept a payer, account ID, admin flag or arbitrary callback. A Nest must be both selected and currently accessible. Admin and member are resident roles. Guests see only bills they paid or share, their own balances, and payments involving them. The legacy list_housemates name is retained for compatibility.
- `M` expands to `stayId, month` with month supplied as `YYYY-MM-01` or `YYYY-MM`. Both `2026-12-01` and `2026-12` select December 2026. Responses use the first day. For `list_expenses`, start with only `stayId` from `list_stays` and `month`. Omit unused filters. Calendar dates use YYYY-MM-DD in Asia/Kolkata, years 2000–2099. Timestamps use UTC RFC 3339. `V` expands to M plus `revision`, the nonnegative integer from a fresh month read. Every M read includes `stayId, month, revision, locked` alongside the listed fields.
- `P` means optional `limit` (1–100, default 25) and optional opaque `cursor`. Paged results include `nextCursor` or null. Bind cursors to grant, filters, ordering and snapshot. Return STALE_CURSOR on changed results. Order expenses by date descending, approval time descending, then ID. Order other pages by ID.
- Monetary fields are safe integer INR paise. `Expense` is {expenseId, title, kind, date, amountPaise, payerId, shares, merchant}, where shares maps member ID to paise. Merchant is null or {id, name, iconKey}. Custom names have null id and iconKey. `Transfer` is {fromMemberId, toMemberId, amountPaise, pendingPaise, paid}. Never include emails, private notes, credentials or another resident’s day-level availability.

## Reads and previews

All 22 tools have `readOnlyHint: true`. A plus sign requires both scopes. A question mark marks an optional field.

| Tool | Inputs | Scope | Output and limits |
| --- | --- | --- | --- |
| list_merchants | none | ledger:read | active merchants with suggested categories |
| list_stays | P | stays:read | stays[] with stayId, name, locality, myMemberId, isAdmin |
| list_housemates | M, P | stays:read | members[] with memberId, name, role, start, nullable end, linked for the month (link status omitted for guests) |
| get_month_summary | M | ledger:read | expenseCount, totalPaise and totalsByKind for visible bills, nestTotalPaise for shared bills only (residents), mySharePaise, myNetPaise, myOutstandingPaise (null until finalized, then unpaid outgoing total) |
| get_my_availability | M | availability:read | days[] with date and status HOME, AWAY, UNKNOWN or OUTSIDE for each calendar day |
| get_availability_summary | M, P | availability:read | members[] with memberId, homeCount, awayCount, unknownCount within membership |
| list_expenses | M, P, kind?, payerMemberId?, merchantId? | ledger:read | expenses[] of approved Expense matching all supplied filters |
| get_expense | M, expenseId | ledger:read | expense with all shares, canRemove for this caller |
| preview_expense_split | M, bill fields | stays:read + ledger:read | payerId, amountPaise, shares, rule (OWNERS_EQUAL or MANUAL), canAdd based on month lock and eligibility |
| get_balances | M | ledger:read | balances[] with memberId, paidPaise, sharePaise, netPaise before settlements. Positive receives, negative owes |
| list_settlements | M | ledger:read | phase ESTIMATED or FINALIZED, transfers[] of Transfer. With settlements:undo, finalized results also include reversiblePayments with paymentId, toMemberId, amountPaise and at. Compute open plans on demand. Use stored instructions and paid flags once finalized |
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

Use `title` (1–80 trimmed characters), `date`, `kind`, `amountPaise` (1–100,000,000) and conditionally `participantIds`. Require a date in the month through today and caller membership that day. Use [ledger rules](../src/server/ledger.ts) and [equal](../src/domain/ledger.ts) for both preview and commit.

- RENT, ELECTRICITY, WIFI, MAID, COOK and SOCIETY_MAINTENANCE omit participantIds. Resolve the admin and members active on that date, including those away. Guests are excluded. The wire rule remains OWNERS_EQUAL.
- All other categories require explicit unique participants who belonged on that date. Never infer inclusion from availability.
- Require 1–100 participants and at least one paisa each. Divide equally and give one extra paisa to each of the first remainder members in sorted ID order.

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
