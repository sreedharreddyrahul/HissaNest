# Merchant tags for HissaNest

**Design reference** · [Interactive prototype](merchant-tags.html) · [Current expense form and list](../../src/client/workspace.tsx)

## Implementation notes

See [ADR 5](../../adr/adr_005_merchants.md) and the [wire contract](../../src/contracts/nest.ts). The live mutation accepts a merchant object containing either id or name. An explicit null clears a tag. The preview uses illustrative data. The app preserves the existing ledger categories and starts with only the payer selected for manual splits.

## User flow

One optional merchant answers “Where did we buy it?” Category continues to answer “What was it?” and controls the split. Description holds the actual purchase, such as “Dinner after cricket”. A Swiggy order and a Swiggy Instamart order appear separately.

1. **Add expense** keeps Description first. Place a compact Merchant field directly below it. Show up to three recently used merchants for this Nest as icon and name buttons. For a new Nest, show popular choices. One tap selects a merchant. Show the selection with Change and Clear actions. No default selection.
2. **Find a merchant** opens a searchable popover on desktop or a bottom sheet on mobile. Focus search and show the matching icon, full name and service type. Search case-insensitively across names and aliases. “Swiggy” returns both services. “Instamart” returns only Swiggy Instamart. Enter selects a highlighted option. Escape cancels and restores focus. Keep touch targets at least 44 px high. Never require horizontal scrolling.
3. **Missing merchant** offers “Use ‘Lakshmi Stores’” after trimming the query. Show a storefront icon and the entered name. Store the custom name on this expense only. Reuse distinct custom names from the Nest’s visible history as suggestions. No global catalogue writes. Leaving the field blank means Untagged.
4. **Category and split** keep current controls. A merchant may offer an explicit “Use Groceries” shortcut for a matching purchase. Never override an edited category or silently change an owner-based split. Do not change the title, participants, date, amount or payer when picking a merchant.
5. **Review expenses** shows the merchant icon in the existing category tile, description as the headline, merchant name next to date and payer, and amount aligned right. Wrap metadata on narrow screens. Keep category visible with expanded shares. Untagged rows retain the category icon. Dashboard recent expenses reuse this row without filters.
6. **Filter** adds a Merchant button to Monthly expenses with All, merchants used this month, and Untagged. Show a removable selection, matching count and subtotal for the selected month. Filter only the list. Dashboard, balances, settlement plans and finalization always use the entire ledger. Reset the filter when switching Nest or month.
7. **Correct a tag** from expanded shares with Add merchant, Change or Remove tag. Only the payer in an open month can do this. Save explicitly, display conflicts and preserve the draft. Locked months remain read-only.

## Lookup and icons

Seed a versioned global Merchant lookup. Start with Zomato, Swiggy, Swiggy Instamart, Blinkit, Zepto, BigBasket, Flipkart Minutes, Amazon, DMart, Uber and Ola. Use separate stable IDs for each service. Keep the catalogue independent of order integrations. It needs no provider login.

| Field | Rule |
| --- | --- |
| id | Immutable slug, unique primary key |
| name, aliases | Display name and normalized search terms |
| iconKey | Allowlisted local asset key, never an arbitrary URL |
| suggestedKind | Optional FOOD, GROCERIES or OTHER |
| active, sortOrder | Retire without deleting history, control initial ordering |

Bundle approved merchant logos locally in consistent padded 32 px tiles, with a 20–24 px mark. Keep brand colors, use the full service name alongside and hide decorative icons from assistive technology. Use a local Lucide storefront or category icon on asset failure. The prototype uses [local App Store icons](merchants/README.md), including the parent Flipkart icon for Minutes. No third-party image requests.

### API

Extend the existing [Nest API](../../src/client/api.ts) with a typed, authenticated lookup action. Use the existing Origin, session and X-HissaNest checks. An example POST to `/api/stay` follows.

~~~json
{"action":"listMerchants"}
~~~

~~~json
{
  "version": 1,
  "merchants": [
    {"id":"swiggy","name":"Swiggy","aliases":["swiggy food"],"iconKey":"swiggy","suggestedKind":"FOOD"},
    {"id":"swiggy-instamart","name":"Swiggy Instamart","aliases":["instamart","swiggy mart"],"iconKey":"swiggy-instamart","suggestedKind":"GROCERIES"}
  ]
}
~~~

Fetch active entries once when Expenses or Add expense opens. Share the in-flight request and cache in memory for the session. Search locally. Clear on sign-out. Derive recent choices from this Nest’s loaded expenses, newest first. No query per keystroke. A failed lookup offers Retry and manual entry without blocking expense creation. Preserve selected values during retry. The prototype uses sample data and makes no network calls.

### Save and read

- Add nullable merchantId referencing Merchant and nullable merchantName for a custom name to Expense. Enforce at most one populated. Existing rows remain untagged. Custom names are trimmed, 1–60 characters, rendered as text. Resolve exact known names to their IDs and reject invalid or retired IDs on new assignments.
- Extend the expense action with optional merchantId or merchantName. Add setExpenseMerchant with stay, month, revision, expense and a merchant ID, custom name or explicit null for clearing. Check payer, current membership, revision and open month inside one transaction. Advance revision without rewriting any shares.
- Return merchant as null or {id, name, iconKey} on expense reads. Custom entries have null id and a storefront icon. Join catalogue rows on reads, including inactive historical merchants, so the dashboard works without a second lookup.
- Mirror the merchant field on MCP list_expenses and get_expense and allow an optional merchantId filter on list_expenses. Reuse ledger:read and the existing Nest boundary. Update strict schemas, fixtures and pagination keys together. No new MCP write access.

## Delivery and acceptance

1. Start with additive schema, seed, lookup and read/write contract tests against disposable Postgres. Check missing, conflicting, inactive and custom values, unknown icon keys, cross-Nest requests, payer checks, stale revisions and locked months.
2. Implement the picker, list and correction flow. Check mobile keyboard, focus return, long names, network failure, form preservation and existing untagged expenses. Verify the list subtotal against the visible rows and confirm balances and participant shares do not change.
3. Verify MCP output for selected Nests, run the full regression suite, then test the dev deployment before production. Keep the pilot reversible by hiding the UI and retaining nullable columns.
