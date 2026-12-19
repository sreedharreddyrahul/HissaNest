# ADR 0 — Contract-first, test-first development

**Accepted · 2026-12-13 · Engineering standards**

## Context

A Stay spans membership, calendars, shared expenses and settlement. A new dashboard can reuse those capabilities. A change to who pays rent or who sees dates changes their meaning across screens. We need a way to distinguish those changes and catch incompatibilities before release.

## Decision

Keep one TypeScript package with explicit boundaries. Start a feature by describing observable behavior, define its contract, then write a failing test before implementing it. Use the same sequence for a bug by first reproducing it in a test.

### 1. Record the decision

Start a [feature ADR](template.md) for a new capability or a change to business rules, permissions, persisted data, API compatibility or architecture. Give examples of success and failure and record alternatives. Link its contract and tests in the record. A styling or layout change that preserves behavior can use the existing ADR and tests.

This decision leaves navigation, screen layouts, future split methods and import integrations open. [Roadmap examples](../docs/STAY-PLAN.md) remain proposals until accepted in a feature record.

### 2. Define the contract

For each action specify the actor, scope, input, result, failure statuses, side effects and retry behavior. Include units, nullability and privacy boundaries. Use [Zod schemas](../src/contracts/stay.ts) as the wire definition for `POST /api/stay`. Derive TypeScript types from them. A new request action requires a corresponding result schema.

The server validates incoming data at runtime and checks session, membership and permission inside the service. The client imports types only. Provider tests validate actual JSON responses, including errors, against the schemas. SimpleWebAuthn owns credential verification. Transport failures can occur before the service returns JSON.

Prefer additive changes. For breaking changes, introduce a compatible action or version, support existing clients during rollout, then remove the old path under a documented migration plan. Review strict response schemas whenever a field is added, especially for private data.

### 3. Prove behavior before implementing

| Layer | What to prove | Run |
| --- | --- | --- |
| Unit | Pure calculations, calendar boundaries, retries and state changes | `npm run test:unit` |
| Contract | Valid and invalid messages, client serialization and fields that must stay private | `npm run test:contract` |
| Integration | HTTP service, authorization, transactions and real SQL using disposable PGlite | `npm run test:integration` |

Run the smallest relevant test and confirm it fails for the intended reason. Make it pass with the smallest implementation, then refactor with tests green. Keep expected results independent of the implementation. Use deterministic fixtures and synthetic identities. Exercise changed UI flows in a browser, including keyboard use and narrow screens. Prefer assertions about user actions and outcomes over markup snapshots.

For example, a guest saving February 2028 from the 16th submits 15 outside days, 13 home days and one away day. A successful save advances the revision once. Reusing the old revision returns 409. A housemate sees counts only. See the [service test](../tests/integration/service.test.ts) for these checks. A schema can check symbols, while the service must check the dates against membership.

### 4. Keep the boundaries small

- Put browser code in `src/client`, transport schemas in `src/contracts`, pure calculations in `src/domain`, and authentication, authorization and persistence in `src/server`. Reserve `src/shared` for environment-independent values such as branding.
- Both client and server can use the domain. Contracts can use domain constants. Domain code has no dependencies on HTTP, SQL or React. Keep the Vercel adapter in `api/` thin.
- Group growing features by name within these boundaries. For example, a settlement change can span `domain/settlement.ts` and `server/settlement.ts`. Add a subfolder when several related files need it. Avoid scaffolding empty layers.
- Keep money in integer paise and test that shares sum to the expense. Preserve the distinction between unknown days and days outside membership. Test stale writes, duplicate submissions and forbidden access when relevant.
- Keep secrets server-side and out of fixtures and logs. Review changes under `prisma/migrations/` separately. Plan data compatibility and rollback before applying SQL. Builds and automated tests must run without hosted credentials.

### 5. Verify and review

Run `npm ci` on a clean checkout and `npm run verify` before merging. [CI](../.github/workflows/ci.yml) runs type checking, all tests and both builds. In the pull request link the relevant ADR, summarize contract changes, and record verification and any remaining manual checks.

## Alternatives and consequences

Separate frontend and backend packages would allow independent releases but would require a contract publishing process. The current single deployment can share types directly. Keeping schemas inside handlers was simpler initially, but left clients duplicating response shapes. Shared schemas and independent examples require maintenance. In return we can change layouts without rewriting business rules, and review contract changes alongside their tests.

Revisit package boundaries if clients deploy independently. Revisit runtime response validation if external consumers or untrusted providers join. Passing local tests alone cannot verify hosted passkey origins or a production migration.
