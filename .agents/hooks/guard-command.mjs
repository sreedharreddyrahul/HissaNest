const mode = process.argv.includes("--mode=codex") ? "codex" : "antigravity";

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

const DENY_RULES = [
  {
    pattern: /\bprisma\s+db\s+push\b/i,
    reason:
      "Blocked: prisma db push is forbidden in HissaNest. SQL migrations under prisma/migrations/ are authoritative (see .agents/skills/hissanest-migration/SKILL.md).",
  },
  {
    pattern: /\bprisma\s+migrate\s+reset\b/i,
    reason:
      "Blocked: prisma migrate reset is destructive and forbidden in HissaNest. Use disposable PGlite tests instead.",
  },
  {
    pattern:
      /(^|[;&|\s])(cat|head|tail|less|more|bat|grep|rg|sed|awk|node|python3?|jq)\b[^\n;&|]*(?:^|[\s"'/])\.env\.(local|production\.local|registration-code\.txt)(?:$|[\s"'])/i,
    reason:
      "Blocked: do not read or print local secret files (.env.local, .env.production.local, .env.registration-code.txt). Use .env.example for variable names.",
  },
  {
    pattern: /\bgit\s+push\b[^\n;&|]*(--force\b|-f\b|\+[\w/-]*main\b)/i,
    reason:
      "Blocked: force-pushing is prohibited by repository guardrails. Confirm explicitly with the user before rewriting shared history.",
  },
  {
    pattern:
      /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/(?:\s|$|\*)|\.(?:\/)?(?:\s|$)|\.git\b|\.local-db\b|prisma\/migrations\b)/i,
    reason:
      "Blocked: refusing destructive recursive deletion of critical project paths (.git, .local-db, prisma/migrations, or workspace root).",
  },
];

function respond(decision, reason) {
  if (mode === "antigravity") {
    const out = reason ? { decision, reason } : { decision };
    process.stdout.write(JSON.stringify(out));
    process.exit(0);
  }
  if (decision === "deny") {
    process.stderr.write((reason || "Blocked by HissaNest command guard.") + "\n");
    process.exit(2);
  }
  process.exit(0);
}

try {
  const raw = await readStdin();
  const payload = raw ? JSON.parse(raw) : {};
  const command =
    payload.toolCall?.args?.CommandLine ??
    payload.tool_input?.command ??
    payload.tool_input?.cmd ??
    "";

  if (typeof command === "string" && command.trim()) {
    for (const rule of DENY_RULES) {
      if (rule.pattern.test(command)) respond("deny", rule.reason);
    }
  }
  respond("allow");
} catch {
  // Fail open on malformed input so a broken payload never stalls unrelated work.
  if (mode === "antigravity") process.stdout.write("{}");
  process.exit(0);
}
