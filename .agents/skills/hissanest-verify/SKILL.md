---
name: hissanest-verify
description: >-
  Runs the appropriate HissaNest verification gates (typecheck, unit/contract/integration
  tests, builds, style check, and smoke scripts). Use before finishing changes or
  when triaging CI failures in HissaNest.
---

# HissaNest Verification

Verification uses a disposable local PGlite database and requires no `.env` file.

## Targeted checks (fast feedback)

- TypeScript only: `npm run typecheck`
- Pure domain math & helpers: `npm run test:unit`
- Zod wire schemas & privacy boundaries: `npm run test:contract`
- HTTP service, auth, SQL migrations, MCP, chat, retention: `npm run test:integration`
- Build + compiled CSS check: `npm run build && node scripts/check-styles.mjs`

## Full CI gate

Run before committing or finalizing significant changes (mirrors `.github/workflows/ci.yml`):

```sh
npm run verify
```

This executes `npm test && npm run build && node scripts/check-styles.mjs && npm run build:demo`.

## Reporting

- State exactly which commands ran and their outcomes.
- Clearly note any checks not run (for example, live browser inspection, hosted DB checks, or live MCP smoke checks).
- Never claim a live deployment or hosted DB migration passed unless actually verified.
