# ADR 7 — Private account photos

**Proposed · 2026-12-20**

Members can use one profile photo across their Nests. The browser previews a centered square crop of a JPEG, PNG or WebP up to 10 MiB. Only a 192 × 192 JPEG thumbnail is submitted. Keep the existing 32 KiB JSON request limit.

The [Nest API](../src/contracts/nest.ts) accepts getProfilePhoto and setProfilePhoto for the signed-in account only. The latter takes a Base64 JPEG of at most 23,040 bytes or null for removal. Both return the saved Base64 WebP or null. Invalid data returns 400, missing sessions 401 and oversized bodies 413. Replacing or removing a photo is safe to repeat. Photos are excluded from member lists, invitations and MCP responses.

Validate dimensions and re-encode without metadata on the server. A nullable binary column avoids Base64 storage overhead and separate object storage permissions. Apply [migration 008](../prisma/migrations/008_profile_photos/migration.sql) before release. Older builds ignore the column. See [service tests](../tests/integration/service.test.ts).
