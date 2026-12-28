# ADR 014 — Emergency contacts belong to a Nest membership

**Accepted · 2026-12-28 · Nestmates**

## Context

Residents need a phone number they can find quickly in an emergency. A person may belong to multiple Nests with different contacts. Monthly financial records can outlive membership.

## Decision

Store one optional contact per linked Nestmate in a separate table. Current membership uses the date in India, independently of the selected expense month and availability. The owner, including a guest, and the current admin can edit or remove a contact. Only the owner and current residents can read it. Removal deletes the contact in the same transaction after balance checks pass.

## Contract and examples

The [session API](../src/contracts/nest.ts) provides contactStatus for visible membership IDs and saved flags, getContact for a single record or null, saveContact for replacement and deleteContact for removal. Require a name, relationship and international phone number. Invalid input returns 400. Ineligible targets and unauthorized access return 403. Writes serialize with role changes and removal.

Show sharing terms before saving. A call or clipboard copy requires a user action. Exclude contact fields from monthly responses, Ask Nest, MCP and audit snapshots. Audit events retain the actor, Nest, timestamp, source and operation under the existing retention policy.

## Alternatives and consequences

Account-wide storage would share contacts across Nests. Embedding them in member rows would expose details to snapshot history. Apply migration 016 before deploying the app. If rolling back the UI, retain deletion on membership removal until the table is retired.

## Verification

Exercise guest isolation, admin handoff, redaction, cross-Nest denial and removal in the service integration suite. Check the call link, copy action and editing on desktop and mobile using synthetic data.
