# ADR 8 — Entertainment and subscription merchants

**Proposed · 2026-12-20**

Movie tickets and streaming services need distinct totals in expense reports. Use Entertainment for ticketing and Subscriptions for streaming instead of grouping both under Other. The person recording an expense selects the participants. A subscription entry records one payment and never schedules a recurring charge.

The [Nest contract](../src/contracts/nest.ts) uses [ledger categories](../src/domain/ledger.ts). A signed-in member can list merchants. Existing expense permissions, integer paise, revision checks and category validation apply. For example, Netflix can be shared by two selected residents. A Netflix expense submitted under Entertainment is rejected. See [service tests](../tests/integration/service.test.ts).

Commit [009](../prisma/migrations/009_entertainment_kinds/migration.sql) before applying [010](../prisma/migrations/010_entertainment_merchants/migration.sql) so PostgreSQL can use the new enum values. Both migrations can be repeated. For rollback, deactivate the new merchants and retain category support for recorded expenses.
