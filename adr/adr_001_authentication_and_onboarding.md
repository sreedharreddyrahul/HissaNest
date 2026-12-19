# ADR 1 — Passwordless onboarding and Stay invitations

**Accepted · 2026-12-13 · Identity and membership**

Sign-in and recovery superseded by [ADR 2](adr_002_google_only.md). The invitation rules still apply.

## Decision

Anyone can register and create a Stay. Existing users sign in with their original passkey. The device handles face, fingerprint or PIN verification. Retire the shared registration secret. A signed-in account gains access to another Stay only by claiming a specific invitation.

Admins share one private link per housemate, valid for 48 hours. A link opens a preview naming the Stay, admin and intended housemate. Signed-in users confirm the account before joining. New and returning users can choose to join as part of signing up or signing in. Opening a link alone never consumes it. The dashboard opens on the joined Stay.

## Contract and failure cases

See [Stay actions](../src/contracts/stay.ts). The invitation token travels in the URL fragment and a same-origin POST body. Store its hash on the server. Preview returns limited names only. Joining consumes the invitation and links the existing member in one transaction. Replacement invalidates the previous link. Reject expired, reused and replaced links with 403. Return 409 for an existing membership without consuming the invitation. Keep manual entry for old codes.

A verified login issues a 30-day session renewable in its last week. Signing out revokes it. Additional credentials require a recent login. A second passkey or a previously linked Google identity can restore access. Never merge by display name or email. Google uses a server-side authorization code exchange with PKCE and one-use state. Hide this option without credentials. A previously unlinked Google identity must explicitly register or link from the existing account.

## Consequences and verification

Open registration removes a shared secret and increases abuse risk. Retain challenge throttling, monitor resource use and keep Stay data membership-scoped. Anyone with a forwarded link can claim the named slot, so share privately and replace leaked links. Recovery requires setup before losing access. Existing schema, account IDs, invitations and passkeys remain valid. Rolling back restores the old registration gate, so preserve its configuration during rollout. Google-only users need a passkey before rollback.

Run [service tests](../tests/integration/service.test.ts) and [auth tests](../tests/integration/auth.test.ts). Check new, signed-out and signed-in invitations in separate browser contexts. Verify Google on a configured test origin before enabling it for users.
