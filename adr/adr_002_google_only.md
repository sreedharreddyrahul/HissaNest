# ADR 2 — Google-only sign-in

**Accepted · 2026-12-13 · Supersedes the sign-in and recovery sections of [ADR 1](adr_001_authentication_and_onboarding.md)**

## Decision

Use one **Continue with Google** button for new users, existing users and invitation links. Google owns account recovery. Disable passkey creation, backup enrollment and standalone passkey sign-in in both the client and the API. Keep existing sessions and the membership rules from ADR 1. A Google outage prevents new sign-ins. Use separate OAuth clients per environment.

## Contract and migration

The [Stay contract](../src/contracts/stay.ts) accepts a Google continuation. A verified provider subject identifies the account. A first visit creates an empty account. Previously issued Google login and signup intents remain compatible.

An existing member must prove ownership before connecting their original Stay. On the original hostname, sign in with Google and choose **Restore my Stay** before joining or creating another Stay. Only a recent Google session can request a short-lived, single-use recovery challenge. An original verified device credential proves ownership of the old account. The server rejects stale sessions, reused proofs, already linked source accounts and Google accounts with memberships. Names and email addresses cannot substitute for proof.

On success the transaction moves the Google subject to the original account, retires the empty placeholder, revokes both accounts' sessions and issues a replacement session. Membership IDs, admin permissions and balances remain unchanged. No schema migration is required. Rolling back the application would re-enable the old authentication methods.

## Verification

The [integration test](../tests/integration/auth.test.ts) uses a simulated Google exchange and a signed WebAuthn assertion. It verifies recovery, replay rejection, owner permissions and subsequent Google sign-in. [Contract tests](../tests/contract/stay.test.ts) reject removed actions.
