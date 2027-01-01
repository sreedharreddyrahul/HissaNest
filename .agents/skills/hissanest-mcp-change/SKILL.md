---
name: hissanest-mcp-change
description: >-
  Safely updates or audits HissaNest MCP tools, resources, OAuth scopes, and
  docs. Use when modifying src/server/tools.ts, src/server/resources.ts,
  src/server/issuer.ts, mcp/gateway.ts, or MCP documentation.
---

# HissaNest MCP Change Checklist

HissaNest exposes a separate Vercel Streamable HTTP gateway under `mcp/` backed by the app issuer (`api/connected.ts`).

## Safety invariants (never weaken)

- **Mandatory browser approval for writes**: Every external write is a proposal reviewed and approved in the browser at `/connected-apps?review=<changeId>`. Never add an MCP tool that commits writes directly or approves proposals.
- **No scope drift**: Existing grants must never expand automatically when new Nests, roles, or scopes are added.
- **Resident data**: Follow ADR 019 for opt-in external MCP access to limited bill, staff and alert fields. Enforce current residency and domain scopes. Never expose raw profiles, photos, phone numbers, notes, emergency contacts, invoice numbers or provider account references. Keep all resident tools out of Ask Nest (`api/chat.ts`).
- **Ask Nest stays read-only**: Keep `api/chat.ts` strictly read-only with `:free` OpenRouter models only.
- **Role enforcement**: Always re-check current Nest role (`ADMIN`, `MEMBER`, `GUEST`), Nest selection, revision, and idempotency key on every call. Guests see only their own permitted slice.

## Steps

1. Review `docs/mcp-tools.md`, `docs/mcp-resources.md`, `docs/mcp-dev.md`, and `adr/adr_011_connections_and_history.md`.
2. Make minimal changes in `src/server/tools.ts`, `src/server/resources.ts`, `src/server/mcp-input.ts`, and (if scopes/protocol change) `mcp/gateway.ts` and `src/server/issuer.ts`.
3. Use strict Zod input/output schemas (reject extra keys). Keep monetary fields in integer INR paise and dates in `YYYY-MM-DD` / `YYYY-MM-01`.
4. Update `docs/mcp-tools.md` / `docs/mcp-resources.md` so tool counts, scopes, and examples match the code.
5. Verify:
   - Run `npm run test:integration` (covers `tests/integration/mcp.test.ts` and `tests/integration/chat.test.ts`).
   - Run `npm run verify`.
   - If live Dev/Prod endpoints are deployed and network is authorized, run `node scripts/smoke-mcp-dev.mjs` (or `--production`).
