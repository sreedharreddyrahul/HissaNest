# ADR 019 — Optional resident access through MCP

Accepted for Dev. Extends ADRs 011 and 015–018 for external clients only.

## Decision

Allow a current resident of a selected Nest to opt in to the [resident tools](../docs/mcp-tools.md#resident-tools) and six corresponding resources. Recheck current membership using the India calendar, including for historical queries. Existing grants and Ask Nest keep their existing permissions. Staff directory, salary, attendance, bill and alert access have distinct scopes. Alerts require underlying read access and totals cover only permitted domains.

Expose named schedules, staff names and roles, operational dates, amounts and statuses through strict output schemas. Never send raw profiles, emergency contacts, account references, invoice numbers, phones, photos or notes. Administrative setup and changes to rates or schedules stay in HissaNest. Keep private event types out of generic MCP history.

Compute missing occurrences and reminders without changing business records. Every write goes through a grant-bound, expiring browser review. Recompute effects under the Nest lock before approval. Check both schedule and invoice versions, salary balance, previous link or attendance, and payment-month ledger revision as applicable. Apply using the app's existing handlers and audit source. No bank transfers or automatic matching.

## Delivery

No schema changes. Use existing migrations through 022. Deploy the issuer and gateway together, verify matching discovery scopes and check synthetic reviews with the SDK. Roll back both services together. Disable writes on both projects to suspend approvals.
