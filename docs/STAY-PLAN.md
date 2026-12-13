# HissaNest · Stay, availability and month-end settlement

The authenticated local app now covers Stay creation, invitations and monthly availability. The original two-person ledger remains a separate demo. The dashboard, equal-share expense posting and month-end settlement are available. The remaining plan includes additional split methods. The hosted hissanest schema is installed and connected to the preview on localhost:4391. Fold and other plugins are deferred.

## First visit

1. Create or join a Stay. Enter a nickname, locality, time zone and currency. Use the Stay's local dates.
2. Add the original residents as owners with a responsibility start date. Show the five shared costs before confirmation. Later joiners select owner or regular member explicitly. Administration is a separate permission. A placeholder member can be linked to a signed-in account later. Anyone owing money must link their account to mark payment.
3. Open the current month. Display each person's eligible days. Show Home, Away, Unknown and Outside stay. Membership and owner dates determine responsibility. A holiday never ends ownership.
4. Land on a dashboard with Stay and month selectors, my availability, expenses needing review, projected net balance and last month's pending payments.

## One-tap availability

Keep **Update my dates** visible throughout every open month, including onboarding and expense review. Offer Home all month, Away all month, Home except…, Only home on…, and Edit specific dates. All means eligible days only. Preview exact dates and counts before save. The two exception modes explicitly confirm the rest of the eligible dates. Edit specific dates leaves other dates unchanged.

| Situation | Behavior |
| --- | --- |
| Multiple trips | Select several inclusive ranges. Combine adjoining or overlapping dates with the same state. |
| Changed plans or early return | Preview replacements, including conflicting days. Confirm once. Clear dates to return to unknown. |
| Return date unknown | Enter last confirmed away day. Leave subsequent dates unknown. |
| Cross-month trip | Show separate month summaries, retain explicit dates across the boundary. Never copy last month's assumptions. |
| Move in, move out, rejoin | Only include membership days. Keep gaps outside the Stay. Preserve old statements. |
| Partial day or guest meal | Use whole days for the calendar. Override participants on that expense. |
| Month already finalized | Read only. Record a linked adjustment in an open month if needed. |
| Two devices edit at once | Require the expected month revision. On conflict reload and preview changes again. |

Example for June: Dev is home June 1–8 and 21–30, away 9–20. One Home except… selection records 18 home and 12 away. A person who joined June 16 has only 15 eligible days. Do not count June 1–15 as absent.

## Expense defaults

| Cost | Proposed suggestion |
| --- | --- |
| Rent, electricity, Wi-Fi, maid, cook | Equal among responsible owners even when absent all month or dates unknown. Review any owner change inside the bill period. |
| Same-day shared meal or groceries | Suggest those confirmed home. Review unknowns and allow individual overrides. |
| Shared supplies over a period | Optional person-days. Weight each member by confirmed home days in the selected period. |
| Personal, guest, special purchase | Choose participants and amounts manually. The payer need not participate. |

Four full-month owners split ₹8,000 of common costs at ₹2,000 each even if one is away throughout. For ₹6,000 of shared supplies with 30, 20, 10 and 0 home days, the optional person-day suggestion is ₹3,000, ₹2,000, ₹1,000 and ₹0. This differs from splitting each day's purchases by that day's residents.

Keep suggestions editable. Unknown dates, no eligible participants or no owners require review only for affected expenses. Allow manual resolution. Never distribute an empty group's cost automatically. Round in paise using largest remainders with stable member ID tie-breaking. Date changes refresh drafts and flag affected approvals for review without changing confirmed amounts. Fixed bills remain unaffected by travel.

## Month end

1. During the month show estimates only. At month end the Stay admin reviews open issues, confirms all shares and finalizes in one database transaction. The next month can start while older payments are pending.
2. Freeze each person's net = paid minus assigned shares. Require the net sum to equal zero. Match debtors to creditors by outstanding amount, breaking ties by member ID, until every paise is allocated.
3. A debtor sees a checklist of recipients and amounts, then one **Mark settled** action for the whole month. Example: pay Mira ₹800 and Sam ₹200, then confirm once for ₹1,000. No partial tracking, money movement or creditor approval. Display “Marked paid by Dev” with time. This is self-reported.
4. Only the authenticated debtor can set their own settledAt once on a finalized negative statement. Repeating the request returns the original timestamp. Positive and zero statements need no action. A finalized month is complete when there are no unpaid debtors, including a zero-debt month. Retain prior month history separately.

## Proposed PostgreSQL design

See prisma/schema.prisma. Composite keys keep expense shares and payment instructions within the correct Stay and month.

- Account → StayMember ← Stay. A person can belong to multiple Stays.
- StayMember → MembershipPeriod → AvailabilityDay. Date range selections produce one confirmed row per eligible day. Missing rows inside membership mean unknown.
- Stay → StayMonth → Expense → ExpenseShare. Payer and beneficiaries reference members independently.
- StayMonth → Statement → PaymentInstruction. Each instruction connects a debtor statement to a creditor statement. Derive the paid flag from settledAt.

Before any migration inspect existing schema and migrations read-only, isolate new objects from unrelated tables and review the SQL. Add database checks for positive amounts, non-overlapping membership periods, ordered dates, first-of-month keys, valid debtor flags and distinct payment parties. Validate day containment, expense totals, authorization and finalization locks transactionally. Split service periods at month boundaries with explicit amounts. Keep credentials server-side. Add correction references and audit history before production.

## Verification and open decisions

Run npm test. The standalone rule examples cover three-person daily combinations, all contiguous membership spans for 28–31 days, multiple trips, exact rounding and debtor permissions. They do not test the future database or UI. Integration tests should cover invite linking, unauthorized access across Stays, concurrent saves, cross-month edits, finalization retries, multiple recipients and corrections.

Proposed defaults to confirm: equal fixed shares for full-period owners, manual resolution for owner changes, whole days, self-edited availability and admin finalization. Future Fold imports should create reviewable drafts only.
