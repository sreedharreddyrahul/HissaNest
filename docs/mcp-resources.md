# HissaNest MCP resources

Production and Dev support the [MCP resource protocol](https://modelcontextprotocol.io/specification/latest/server/resources) on their [existing endpoints](mcp-dev.md). Resources provide read-only context. Use tools for filtered queries, previews and reviewed changes. Client interfaces choose which resources to show.

## Reading a month

1. Call `resources/list`. Follow `nextCursor` with the same connection until it is absent. The list includes the guide, permitted indexes and current-month links for selected Nests when the app has `stays:read`.
2. Read `hissanest://nests` for a permitted `stayId`. Call `resources/templates/list` for the templates available to the connection.
3. Call `resources/read` with a concrete URI. Replace the example UUID with the Nest ID. Both `2026-12` and `2026-12-01` select December 2026.

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "resources/read",
  "params": {
    "uri": "hissanest://nests/10000000-0000-4000-8000-000000000001/months/2026-12/expenses"
  }
}
```

Parse `contents[0].text` as JSON for data resources. Follow the returned `nextUri` for subsequent pages. Restart from the first page if the underlying data changes. The server does not advertise subscriptions or change notifications. Read again for fresh data.

## Catalogue

| URI | Contents |
| --- | --- |
| `hissanest://guide` | Markdown guide to units, months, visibility and settlement rules |
| `hissanest://nests` | Authorized Nests and your member IDs |
| `hissanest://merchants` | Active merchant catalogue |
| `hissanest://nests/{stayId}/outstanding` | Outstanding payments and receivables by month |
| `hissanest://nests/{stayId}/history` | Permitted audit metadata |

Append these paths to `hissanest://nests/{stayId}/months/{month}/` for monthly data.

| Paths | Required scopes |
| --- | --- |
| `nestmates` | stays:read |
| `summary`, `expenses`, `expenses/{expenseId}`, `balances`, `settlements` | ledger:read |
| `availability`, `availability/summary` | availability:read |
| `budgets` | budgets:read |
| `budgets/status` | budgets:read and ledger:read |
| `payments`, `credits`, `breakdown`, `spending/people`, `spending/{scope}/categories`, `spending/{scope}/trends` | reports:read and ledger:read |

Use `Personal` or `Nest` for scope. Guests can only use Personal. The breakdown covers the caller. The Nest index needs stays:read, merchants need ledger:read, outstanding months need reports:read and ledger:read, and history needs history:read. All requests require an active grant. Reads reuse [tool permissions and visibility rules](mcp-tools.md). Invalid or inaccessible URIs return the same JSON-RPC error code, -32602. No resource reads arbitrary URLs or files.

## Optional resident resources

Append each path directly to `hissanest://nests/{stayId}/`. All require stays:read, a selected Nest and current resident status. Read tools and resources enforce the [same permissions](mcp-tools.md#resident-tools).

| Path | Additional scopes |
|---|---|
| `bills`, `bills/{month}` | bills:read |
| `staff` | staff:read |
| `staff/{month}` | staff:read and staff:salary:read |
| `alerts`, `dues` | alerts:read plus bills or salary access, limited to those domains |

For example, `hissanest://nests/{stayId}/bills/2026-12` returns December invoices. Unknown amounts are counted separately in dues.

Settlement resources expose the method, methodFixed, opensOn and phase. ESTIMATED means recording is unavailable. OPEN and historical FINALIZED months accept payments on eligible transfers. Use pendingPaise for the recipient cap. Resources never submit payments.
