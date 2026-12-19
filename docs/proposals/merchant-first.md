# Required merchant and participant selection

**Proposed · Supersedes the optional merchant design for new expenses**

## What changes

The first field is **Merchant or service**. It is required. Selecting an entry resolves exactly one type and one split policy. Show them as context. Remove the separate Category control. A person paying rent or a helper should never need to invent a company name. [Try the interaction prototype](merchant-first.html).

| Picker entry | Type | Who shares |
| --- | --- | --- |
| Swiggy, Swish, Zomato | Food | Select people |
| Blinkit, Flipkart Minutes, Swiggy Instamart, Zepto | Quick commerce | Select people |
| BBinstant, BigBasket, DMart | Groceries | Select people |
| Amazon, Flipkart, Meesho, Myntra | E-commerce | Select people |
| Namma Yatri, Ola, Rapido, Uber | Travel | Select people |
| BMTC, Namma Metro | Public transport | Select people |
| Hudle, Playo, Other games | Games | Select people |
| Plumber, Carpenter, Electrician, Painter, AC service, Appliance repair, Other repairs | Repairs | Select people |
| BESCOM | Electricity | All eligible owners |
| Airtel Wi-Fi, JioFiber, ACT Fibernet | Wi-Fi | All eligible owners |
| Homehelp | Maid | All eligible owners |
| Cook | Cook | All eligible owners |
| Rent, Society Maintenance | Housing | All eligible owners |
| Named local merchant | Selected once when created | From its type |

Use aliases such as maid, house help, electricity, internet, broadband, ACT, Jio, landlord and house rent. Search service-specific entries separately. Airtel mobile recharge must never silently turn into a shared Wi-Fi bill. Offer a separate entry for a different service. A provider with several services can share an icon.

## Data model

Keep separate tables for types, merchants and household services. Reuse the existing tables for the ledger and shares.

| Table | Fields and role |
| --- | --- |
| ExpenseType | Stable code, label, splitPolicy, display order and active flag. Keep existing kinds for historical expenses. Add QUICK_COMMERCE, E_COMMERCE, TRAVEL, PUBLIC_TRANSPORT, GAMES, REPAIRS and SOCIETY_MAINTENANCE. Display RENT and SOCIETY_MAINTENANCE together under Housing. Split policy is OWNERS_EQUAL or MANUAL. |
| Merchant | Reuse existing id, display name, aliases, iconKey, active and sortOrder. Replace suggestedKind with a required typeCode foreign key. Each row represents a specific service. Global catalogue entries are curated. |
| StayService | id, stayId, merchantId, displayLabel and active. Optional Stay-specific shortcuts such as “Flat rent”, “Kitchen help” or “Upstairs broadband”. Multiple labels may use one merchant. No personal contact, salary, bank or account details. |
| Expense | Required merchantId on new records, optional stayServiceId, existing kind and rule as historical snapshots. Preserve title, date, amount, payer and revision behavior. |
| ExpenseShare | Retain per-person paise and existing reconciliation rules. |

Use Stay-scoped Merchant rows for private custom providers (nullable stayId, scoped uniqueness and indexed normalized names). Validate global or same-Stay visibility on every write and read. Composite foreign keys keep a service tied to the same Stay and merchant. Keep Rent, Homehelp and Cook as service entries with dedicated types. Separate rent schedules, utility meters and helper payroll would need their own requirements. They are outside this release.

## Add expense

1. Search by brand, service, type or alias. Limit results to one category with the picker filter. This filter never changes an expense type. Present recent choices for this Stay, then grouped options with icons and full names. Use locally hosted brand artwork where available and clear service icons for Rent, Homehelp and Cook. No default merchant.
2. Show a selection such as “BESCOM · Electricity” with Change. Show amount and date, then an optional note. Use the merchant name as the title when the note is empty. Keep the signed-in resident as payer.
3. For manual splits, start with the payer as today. Show “Split equally · 1 of 4”, Select all and Clear. Each full-width row has an avatar, name, checkbox and live amount. The payer can be excluded. Show people search for larger Stays. Search hides rows without changing selection. Select all applies to all eligible residents and states its count.
4. For fixed bills, show “Shared by 3 owners” and their exact shares. Explain that away owners are included. Hide selection controls. Never infer manual participants from availability.
5. Show a sticky review footer with the total, number of people and payer share. Keep save disabled for missing merchant, invalid date or amount, no participants, no eligible owners or less than one paisa per share. Use the existing equal() calculation and stable member IDs.
6. Preserve the manual selection when switching to a fixed bill and back. Date changes recheck membership. Surface removed participants and require review before saving. Give keyboard users native checkboxes, visible focus and focus return. Announce changes to the summary.
7. Existing expense edits must preserve ledger integrity. Permit an explicit merchant correction with unchanged type and policy by the original payer in an open month. A change of type or policy requires a fresh split review and atomic replacement of expense and shares. If replacement is unavailable, block the change. Never silently recalculate a saved split.

## API and migration

- Extend authenticated listMerchants with stay ID and return eligible global and Stay-specific entries, type, policy, icon, aliases and optional service ID. Cache per account and Stay, invalidate on sign-out and catalogue changes. Offer retry on failure. No untyped free-text fallback.
- Let residents create private, typed merchants through a separate setup step with duplicate detection. Only admins manage shared service shortcuts. A missing provider is not a reason to bypass mandatory selection.
- Submit merchantId, optional stayServiceId, date, amountPaise, optional note, Stay, month and revision. For MANUAL send unique member IDs. For OWNERS_EQUAL derive eligible owners on the server. Compare reviewed shares and policy with the current calculation before writing. Return a conflict if the roster, policy or revision changed. Reject client overrides of kind, payer and policy.
- Keep split rules authoritative in one shared resolver for UI preview, server mutations and MCP preview_expense_split. Return type and merchant in ledger reads, allow filtering by both and group reports by the saved type. Keep month summaries independent of filters. Update the MCP preview schema and descriptions alongside the app.
- First add the type table and nullable service references. Backfill only known catalogue mappings, including the current suggested kinds. Introduce new enum values in a separate committed migration before using them. Preserve existing expense kinds, shares, payment instructions and finalized months even if a provider’s current mapping differs.
- Keep unknown historical expenses explicitly labeled “Legacy · merchant missing” or retain their original custom names. Never guess a provider. Use a grandfathered legacy marker plus a database check so new rows cannot omit merchantId. Only a migration can mark a row as legacy. Remove Clear merchant from saved expenses. Roll out the new client before enforcing required merchant on the server, with a reload prompt for stale clients.
- Verify on dev with synthetic Stays first. Test Swiggy vs Instamart, Airtel Wi-Fi vs mobile, missing and retired merchants, cross-Stay isolation, wrong type injection, empty selection, away owners, payer exclusion, date boundaries, odd paise, inactive memberships, retag conflicts, month locks and unchanged historical totals. Ensure rollback retains all new data and the old client cannot bypass required fields.
