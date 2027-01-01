const mode = process.argv.includes("--mode=codex") ? "codex" : "antigravity";

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function getHint(text) {
  if (/prisma\/migrations\/.+\/migration\.sql/.test(text)) {
    return "Reminder: keep SQL migrations additive, commit ALTER TYPE ... ADD VALUE in its own migration before use, and sync prisma/schema.prisma.";
  }
  if (/src\/contracts\/.+\.ts/.test(text)) {
    return "Reminder: contract changed — update/add contract tests and run `npm run test:contract` plus `npm run typecheck`.";
  }
  if (/src\/client\/.+\.css|public\/index\.html/.test(text)) {
    return "Reminder: styles or index.html changed — run `npm run build && node scripts/check-styles.mjs` to verify compiled CSS.";
  }
  if (/src\/server\/(tools|resources)\.ts|mcp\/gateway\.ts/.test(text)) {
    return "Reminder: MCP changed — update docs/mcp-tools.md / docs/mcp-resources.md as needed and run `npm run test:integration`.";
  }
  return "";
}

try {
  const raw = await readStdin();
  const payload = raw ? JSON.parse(raw) : {};
  if (mode === "antigravity") {
    // Antigravity PostToolUse only accepts {} or { overwriteResult }.
    process.stdout.write("{}");
    process.exit(0);
  }
  const target = [
    payload.tool_input?.file_path ?? "",
    payload.tool_input?.patch ?? "",
    payload.tool_input?.command ?? "",
  ].join("\n");
  const hint = getHint(target);
  if (hint) process.stderr.write(hint + "\n");
} catch {
  if (mode === "antigravity") process.stdout.write("{}");
}
process.exit(0);
