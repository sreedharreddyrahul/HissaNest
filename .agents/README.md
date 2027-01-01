# HissaNest Agent Setup (Codex & Antigravity)

Shared workspace instructions, skills, and lifecycle hooks configured for both **OpenAI Codex** and **Google Antigravity**.

## What each tool loads

| File / Folder | OpenAI Codex | Google Antigravity |
| --- | --- | --- |
| [`AGENTS.md`](../AGENTS.md) | Auto-loaded project instructions | Auto-loaded always-on workspace rule |
| `.agents/skills/*/SKILL.md` | Auto-discovered (Agent Skills standard) | Auto-discovered (progressive disclosure) |
| `.agents/hooks/` | Invoked via `.codex/hooks.json` (`--mode=codex`) | Invoked via `.agents/hooks.json` (`--mode=antigravity`) |
| `.codex/config.toml` | Project sandbox, approval policy, and `hooks = true` | Ignored |
| `.codex/hooks.json` | Root-level Codex lifecycle hooks | Ignored |
| `.agents/hooks.json` | Ignored | Antigravity named lifecycle hooks |

## Hooks

All hook scripts are zero-dependency Node ESM (`.mjs`) files in `.agents/hooks/`:

- **`session-context.mjs`** (`SessionStart`): Reports the current Git branch and dirty file count without exposing file contents or secrets.
- **`guard-command.mjs`** (`PreToolUse`): Blocks forbidden or destructive commands (`prisma db push`, `prisma migrate reset`, force-pushing `main`, reading `.env.local` / `.env.production.local` / `.env.registration-code.txt`, deleting `.git` or `.local-db`).
- **`guard-file.mjs`** (`PreToolUse`, Antigravity `edit_file|write_file`): Denies writes to local secret files and asks for confirmation before modifying existing SQL migrations or generated bundle assets.
- **`post-edit-check.mjs`** (`PostToolUse`): Lightweight reminder after edits to migrations, contracts, or styles (Codex prints guidance to stderr; Antigravity returns `{}` cleanly).

### Trusting hooks in OpenAI Codex

Codex skips project-scoped `.codex/config.toml` and `.codex/hooks.json` until you explicitly trust this repository directory in Codex. If you modify any hook script or config, Codex will prompt you to review and re-trust the change.

## Testing hooks manually

```sh
# Antigravity mode (expect decision: deny on stdout, exit 0)
printf '{"toolCall":{"name":"run_command","args":{"CommandLine":"npx prisma db push"}}}' \
  | node .agents/hooks/guard-command.mjs --mode=antigravity

# Codex mode (expect reason on stderr, exit 2)
printf '{"tool_input":{"command":"npx prisma db push"}}' \
  | node .agents/hooks/guard-command.mjs --mode=codex

# Safe command (expect allow / exit 0)
printf '{"toolCall":{"name":"run_command","args":{"CommandLine":"npm test"}}}' \
  | node .agents/hooks/guard-command.mjs --mode=antigravity
```

## Deployment safety

`.agents` and `.codex` are listed in [`.vercelignore`](../.vercelignore) (and `AGENTS.md` is excluded by `*.md`) so agent configs are never uploaded to Vercel deployments.
