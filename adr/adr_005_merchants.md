# ADR 5 — Merchant tags and monthly expense views

**Proposed · 2026-12-19**

A merchant identifies a purchase independently of the split category. Store one optional catalogue reference or custom name per expense. Keep the existing owner and participant rules. The [Stay API](../src/contracts/stay.ts) provides authenticated lookup and validates the selection. Payers can retag their expenses in an open month using the same revision check as removal.

A shared catalogue keeps aliases and icon keys consistent. Free text alone makes service names ambiguous. Inactive merchants remain readable. Existing expenses have no tag. The list filters only the visible subtotal, while balances always include the full month. The MCP ledger scope includes the shared merchant label.

Apply migration 003 before deploying this app version. Verify with the [service integration test](../tests/integration/service.test.ts), [MCP tests](../tests/integration/mcp.test.ts) and responsive browser checks. Roll back the UI and API together and leave nullable columns in place.
