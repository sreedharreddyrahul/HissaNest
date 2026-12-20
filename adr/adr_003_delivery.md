# ADR 3 — GitHub Actions and production delivery

**Accepted · 2026-12-14 · Delivery**

## Context

Changes to shared expenses and authentication need the [ADR 0](adr_000_engineering_standards.md) checks before release. Pull requests must run without production credentials.

## Decision

Use the [Verify workflow](../.github/workflows/ci.yml) as the release path. Keep Vercel Git auto-deploy disabled to avoid duplicate releases. Vercel builds the verified source with its own runtime settings. Database migrations remain separate.

## Contract and examples

| Given | When | Expected result |
| --- | --- | --- |
| Pull request or manual run off main | Verification passes | No production job |
| Main push or manual run on main | Verification fails | No deployment |
| Verified main commit | Main has advanced before the release check | Reject the stale run |
| Current verified main commit | Deployment succeeds | Check the live site up to three times |

## Alternatives and consequences

Serialize deployments so one release cannot interrupt another. Restrict the GitHub production environment to main. To rotate access, create a Vercel token scoped to the hissanest project, replace the production environment secret `VERCEL_TOKEN`, run Verify on main, then revoke the old token. Keep OAuth and database secrets in Vercel.

A failed live check marks the run failed after release. If the site is broken, roll back to the last working deployment in Vercel and revert or fix main before deploying again. This does not undo database changes.

## Verification

Inspect both jobs in Actions. The [production smoke test](../scripts/smoke-production.mjs) checks the homepage, script and stylesheet, Google sign-in configuration and rejection of anonymous Nest reads. Test a full Google login manually after authentication changes.
