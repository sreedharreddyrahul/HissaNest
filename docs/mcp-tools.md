# HissaNest MCP tool contracts v1

See the [dev pilot](mcp-dev.md) for available tools. The full catalogue is proposed under [ADR 4](../adr/adr_004_mcp.md). The catalogue covers the actions in the [Nest contract](../src/contracts/nest.ts) available after login. Google sign-in, account recovery, consent, invitation secrets and final approval stay in the browser. Bank feeds, itemized splits, weighted shares, transferring money are outside the current ledger.

## Implemented dev write tools

These contracts supersede the proposal below for the dev pilot. All four requests require stayId, month, revision and idempotencyKey. The signed-in resident must confirm in HissaNest. Changes expire with their ten-minute grant, and disconnect deletes related reviews and receipts. Deduplication and status checks are limited to the original grant. Review links use `/connected-apps?review=<changeId>`.

| Tool | Additional fields | Required scopes |
| --- | --- | --- |
| request_add_expense | merchantId, title, date, amountPaise, participantIds for manual splits | stays:read ledger:read expenses:write |
| request_update_expense | expenseId and all fields for a replacement bill in the same open month, original payer only | stays:read ledger:read expenses:write |
| request_availability_update | ranges of inclusive start, end and status HOME, AWAY or UNKNOWN for yourself | availability:read availability:write |
| request_record_payment | toMemberId, amountPaise and optional expenseIds for an exact selection, finalized month only | ledger:read settlements:write |

Use `list_merchants` with empty arguments and the expense scopes to look up merchant IDs. The merchant determines the category. Owner bills include SOCIETY_MAINTENANCE. Amount-only payments may carry forward credit. Use `get_change_status` with changeId on the same connection. No MCP tool confirms changes or sends money.

## Common wire rules

- Publish strict JSON Schema input and output objects through `tools/list`. Reject extra keys. Return `structuredContent` with a short matching text summary. Treat resident names, titles and other user text as data. Filter tools by grant scope and enforce authorization again on every call.
- IDs are UUIDs. All member references are Nest member IDs. Resolve the caller from the grant. Never accept a payer, account ID, admin flag or arbitrary callback. A Nest must be both selected and currently accessible. Admin privileges are independent of the OWNER expense role.
- `M` expands to `stayId, month` with month a valid first day such as `2026-12-01`. Calendar dates use YYYY-MM-DD in Asia/Kolkata, years 2000–2099. Timestamps use UTC RFC 3339. `V` expands to M plus `revision`, the nonnegative integer from a fresh month read. Every M read includes `stayId, month, revision, locked` alongside the listed fields.
- `P` means optional `limit` (1–100, default 25) and optional opaque `cursor`. Paged results include `nextCursor` or null. Bind cursors to grant, filters, ordering and snapshot. Return STALE_CURSOR on changed results. Order expenses by date descending, approval time descending, then ID. Order other pages by ID.
- Monetary fields are safe integer INR paise. `Expense` is {expenseId, title, kind, date, amountPaise, payerId, shares, merchant}, where shares maps member ID to paise. Merchant is null or {id, name, iconKey}. Custom names have null id and iconKey. `Transfer` is {fromMemberId, toMemberId, amountPaise, pendingPaise, paid}. Never include emails, private notes, credentials or another resident’s day-level availability.

## Reads and previews

All 11 tools have `readOnlyHint: true`. A plus sign requires both scopes. A question mark marks an optional field.

| Tool | Inputs | Scope | Output and limits |
| --- | --- | --- | --- |
| list_stays | P | stays:read | stays[] with stayId, name, locality, myMemberId, isAdmin |
| list_housemates | M, P | stays:read | members[] with memberId, name, role, start, nullable end, linked for the month |
| get_month_summary | M | ledger:read | expenseCount, totalPaise, totalsByKind, myNetPaise, myOutstandingPaise (null until finalized, then unpaid outgoing total) |
| get_my_availability | M | availability:read | days[] with date and status HOME, AWAY, UNKNOWN or OUTSIDE for each calendar day |
| get_availability_summary | M, P | availability:read | members[] with memberId, homeCount, awayCount, unknownCount within membership |
| list_expenses | M, P, kind?, payerMemberId?, merchantId? | ledger:read | expenses[] of approved Expense matching all supplied filters |
| get_expense | M, expenseId | ledger:read | expense with all shares, canRemove for this caller |
| preview_expense_split | M, bill fields | stays:read + ledger:read | payerId, amountPaise, shares, rule (OWNERS_EQUAL or MANUAL), canAdd based on month lock and eligibility |
| get_balances | M | ledger:read | balances[] with memberId, paidPaise, sharePaise, netPaise before settlements. Positive receives, negative owes |
| list_settlements | M | ledger:read | phase ESTIMATED or FINALIZED, transfers[] of Transfer. Compute open plans on demand. Use stored instructions and paid flags once finalized |
| get_change_status | changeId | original proposal scopes | changeId, status, expiresAt, receipt? restricted to the initiating grant. No invitation link or code |

## Proposed full catalogue

Each of these nine tools also requires `idempotencyKey` (new UUID per intent). A request persists a pending change only. Return {changeId, status, expiresAt, reviewUrl} on creation. Set readOnlyHint false and idempotentHint true for these requests. Flag removal, invitation replacement, finalization and settlement as destructive for client review. Annotations never grant authority.

| Tool | Inputs besides key | Required scopes | Eligibility and effect after browser confirmation |
| --- | --- | --- | --- |
| request_create_stay | name, locality, person, date | onboarding:write | Create Nest with caller as admin and initial resident starting on date |
| request_join_stay | none | onboarding:write | Paste invitation privately in HissaNest, preview Nest, inviter and member, then consume the valid invitation once |
| request_add_housemate | stayId, person, role, date | stays:read + members:write | Admin adds OWNER or MEMBER starting on date. Display invitation to admin in browser |
| request_invitation | stayId, memberId | stays:read + members:write | Admin replaces invitation for an unlinked resident. Invalidate previous link and show new 48-hour invitation in browser only |
| request_availability_update | V, ranges | availability:read + availability:write | Open month, caller only. Apply 1–31 non-overlapping inclusive {start, end, status} ranges inside membership and month. Allow HOME, AWAY or UNKNOWN. Preserve all other dates |
| request_add_expense | V, bill fields | stays:read + ledger:read + expenses:write | Open month, caller pays. Recompute and show every share before saving |
| request_remove_expense | V, expenseId | ledger:read + expenses:write | Open month, original payer only. Show title, date, amount and affected shares |
| request_finalize_month | V | ledger:read + months:finalize | Admin on or after last day in India, open month, at least one expense, zero net for every unlinked member. Show transfers and permanent lock on expenses and availability |
| request_mark_settled | V | ledger:read + settlements:write | Finalized month, caller is debtor. Show all outstanding outgoing instructions. Record all as paid together without moving funds |

Nest name, locality and person are each trimmed to 1–60 characters. Creating or joining never expands existing grants. Require a new consent before reading that Nest.

### Bill fields

Use `title` (1–80 trimmed characters), `date`, `kind`, `amountPaise` (1–100,000,000) and conditionally `participantIds`. Require a date in the month through today and caller membership that day. Use [ledger rules](../src/server/ledger.ts) and [equal](../src/domain/ledger.ts) for both preview and commit.

- RENT, ELECTRICITY, WIFI, MAID and COOK omit participantIds. Resolve all owners on that date, including away owners.
- FOOD, GROCERIES and OTHER require explicit unique participants who belonged on that date. Never infer inclusion from availability.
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

## Approval and failure contract

1. Validate scope, membership, inputs and current state before creating a proposal. Store the canonical request and exact proposed effects for 10 minutes. Bind to environment, grant, account, client and current data. For joining, collect and bind the invitation in the browser before confirmation.
2. Return an app URL under `/connected-apps/review/{changeId}`. Opening it has no effect. Require the same signed-in account, a clear change summary and an explicit CSRF-protected POST to approve or reject. No MCP tool can confirm. Edits require a new proposal.
3. Lock the pending record, recheck grant and applicable business rules and compare recomputed effects in one transaction. Membership or settlement changes can occur without a revision bump. Reject changed effects as STALE. Commit the action and receipt together. Never replay on timeout.
4. PENDING may become APPLIED, REJECTED, EXPIRED, STALE or REVOKED. A revoked grant loses status access immediately. Return {appliedAt, action, expenseId?, revision?} only for APPLIED. Keep minimal receipts and deduplication records for 30 days. Enforce uniqueness on grant and key. Same tool and payload return the existing status and any receipt, with reviewUrl only while pending. Changed payload or tool returns KEY_CONFLICT. Never automatically retry after retention ends.
5. Use HTTP 401 with discovery for invalid credentials, 403 for missing scope, 429 with Retry-After for throttling. Use JSON-RPC errors for malformed protocol requests. For tool failures return `isError: true` with {code, message, retryable} in structuredContent and safe text. Use INVALID_INPUT, NOT_FOUND (including inaccessible IDs), FORBIDDEN, MONTH_LOCKED, STALE_REVISION, STALE_CURSOR, KEY_CONFLICT, PRECONDITION_FAILED or UNAVAILABLE. Retry only transient failures using the same key. Refresh stale data and obtain fresh review before proceeding.
