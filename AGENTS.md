# HissaNest — Agent Instructions

Project instructions for coding agents (OpenAI Codex, Google Antigravity, and compatible tools). Keep changes minimal, contract-first, and verified.

## Project snapshot

- Single TypeScript ESM package (`"type": "module"`, Node 24/26, `strict: true`, `noEmit`).
- Web app + API deployed on Vercel (`public/` static output, thin functions under `api/`).
- Standalone OAuth Streamable HTTP MCP gateway under `mcp/`.
- Legacy mockup under `demo/` (separate from the main app).
- Currency is integer INR **paise**. Calendar dates and months use `Asia/Kolkata` (IST).

## Architecture boundaries (ADR 0)

| Path | Responsibility |
| --- | --- |
| `src/contracts/` | Zod v4 wire schemas & inferred types (`POST /api/stay`, chat, staff, bills). |
| `src/domain/` | Pure calculations (ledger, splits, settlements, trends, budgets, staff). No SQL, HTTP, or React. |
| `src/server/` | Auth, authorization, Nest-level locking, parameterized SQL, MCP tools/resources, Ask Nest, alerts, retention. |
| `src/client/` | React 19 screens, Tailwind v4 CSS, browser API wrapper (`src/client/api.ts`). Import types only from `src/contracts/`. |
| `src/shared/` | Environment-independent helpers/constants (branding, dates, phone validation, select CSS). |
| `api/` | Thin Vercel entry points (`/api/stay`, `/api/connected`, `/api/chat`, `/api/audit-retention`). |
| `mcp/` | Standalone Vercel MCP gateway (`hissanest-mcp` / `hissanest-mcp-dev`). |
| `prisma/` | Authoritative SQL migrations in `prisma/migrations/NNN_<name>/migration.sql`. `schema.prisma` is a reference only. |
| `tests/` | `unit/`, `contract/`, and `integration/` suites using Node's built-in test runner and disposable PGlite. |
| `adr/` | Architecture Decision Records (`adr_000`–`adr_017`). |

## Non-negotiable rules

1. **Contract-first, test-first ([ADR 0](adr/adr_000_engineering_standards.md))**: Update the relevant ADR (for behavior, permission, schema, or API changes), define/update Zod schemas in `src/contracts/`, add a failing test, implement the minimal change, then verify.
2. **Authoritative SQL migrations only**: Never run `prisma db push` or `prisma migrate reset`. Add numbered, additive SQL files under `prisma/migrations/`. PostgreSQL enum value additions (`ALTER TYPE ... ADD VALUE`) must be committed in their own migration **before** a subsequent migration uses them (see `009`/`010`, `017`/`018`, `020`/`021`). Keep `prisma/schema.prisma` in sync as a reference.
3. **Money & dates**: Keep money in integer paise. Test that expense shares sum exactly to the expense total. Assign odd paise deterministically in sorted member ID order. Treat unknown days (`?`) distinctly from outside-membership days (`-`).
4. **Authorization & privacy**: Check session, current membership, role (`ADMIN`, `MEMBER`, `GUEST`), and ledger revision under the Nest lock on the server for every request. Guests see only their own calendar dates, involved bills/balances/settlements, and personal budgets — never Nestmates, Nest Staff, Recurring bills, or Alerts.
5. **MCP & Ask Nest isolation**: External MCP writes require separate signed-in browser approval at `/connected-apps?review=<changeId>`. Ask Nest (`api/chat.ts`) is strictly read-only with free-only OpenRouter models (`:free`). Staff profiles, emergency contacts, and recurring bills/account references stay excluded from MCP and Ask Nest.
6. **Secrets & generated files**: Never read, print, commit, or copy `.env.local`, `.env.production.local`, or `.env.registration-code.txt`. Do not hand-edit generated assets (`src/client/tailwind.generated.css`, `public/app.*`, `public/*.woff2`, `demo/public/app.*`); rebuild with `npm run build` / `npm run build:demo`.
7. **CSP & styling**: `vercel.json` enforces `default-src 'self'`. Do not add external CDNs, inline scripts, or unapproved font/image hosts. Always verify compiled CSS with `node scripts/check-styles.mjs` after style or `public/index.html` changes.

## Commands

- `npm run typecheck` — TypeScript check (`tsc`).
- `npm run test:unit` / `npm run test:contract` / `npm run test:integration` — Targeted Node test suites (no hosted DB required).
- `npm test` — `typecheck` + all test suites.
- `npm run build` — `tsc`, Tailwind v4 CSS compile, and `esbuild` bundle into `public/`.
- `npm run build:demo` — Rebuild standalone `demo/` bundle.
- `npm run verify` — Full gate (`npm test && npm run build && node scripts/check-styles.mjs && npm run build:demo`). Matches CI (`.github/workflows/ci.yml`).
- `npm run offline` — Build and run local PGlite preview server.
- `node scripts/smoke-mcp-dev.mjs` — Signed-out live check for MCP Dev (`--production` for prod).

## Skills

Reusable workflows live in `.agents/skills/`:
- `hissanest-feature` — ADR 0 feature/bug workflow
- `hissanest-migration` — Safe additive SQL migration procedure
- `hissanest-mcp-change` — MCP tool/resource & safety checklist
- `hissanest-ui-verify` — CSS build, style check, accessibility & browser verification
- `hissanest-verify` — Targeted and full verification workflow

## Key docs

- [README.md](README.md) · [adr/README.md](adr/README.md) · [adr/adr_000_engineering_standards.md](adr/adr_000_engineering_standards.md)
- [docs/mcp-dev.md](docs/mcp-dev.md) · [docs/mcp-tools.md](docs/mcp-tools.md) · [docs/mcp-resources.md](docs/mcp-resources.md)
