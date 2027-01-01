---
name: hissanest-migration
description: >-
  Authors and verifies safe additive PostgreSQL migrations for HissaNest under
  prisma/migrations/. Use when adding tables, columns, indexes, constraints, or
  enum values in HissaNest.
---

# HissaNest Database Migration Procedure

The raw SQL files in `prisma/migrations/NNN_<name>/migration.sql` are **authoritative**. Never run `prisma db push` or `prisma migrate reset`.

## Steps

1. **Pick the next migration number**: List `prisma/migrations/` and create `prisma/migrations/<NNN>_<short_name>/migration.sql` using the next 3-digit integer. Never edit an already-applied migration.
2. **Split PostgreSQL enum additions**: If you need `ALTER TYPE hissanest."..." ADD VALUE IF NOT EXISTS '...'`, place it in its **own** migration and commit it **before** any migration that inserts or references that enum value (follow pairs `009`/`010`, `017`/`018`, `020`/`021`).
3. **Write additive, safe SQL**:
   - Qualify objects with `hissanest.` and keep changes backward-compatible so the previous app build continues running during rollout.
   - Use `IF NOT EXISTS` / `ON CONFLICT DO NOTHING` where appropriate for idempotency.
   - Enable Row Level Security (`ENABLE ROW LEVEL SECURITY`) on new tables and attach the appropriate audit trigger (following recent migrations such as `021_bills/migration.sql`).
   - Do not store secrets, raw credentials, or unredacted personal data in audit payloads.
4. **Update reference schema & local runner**:
   - Keep `prisma/schema.prisma` synchronized as the reference data model.
   - Confirm `scripts/local.ts` and test DB bootstrapping apply the new migration in order.
5. **Document rollout order**: Note any required commit ordering (such as enum migrations) in `README.md` and the relevant ADR.
6. **Verify on disposable PGlite**:
   - Run `npm run test:integration` to confirm the full migration chain runs cleanly from scratch.
   - Run `npm run typecheck` and `npm run build`.
   - Do not touch hosted databases without explicit user confirmation; for hosted checks, use `npm run check:db` only when requested and authorized.
