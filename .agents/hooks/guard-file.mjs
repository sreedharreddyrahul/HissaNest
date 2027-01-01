const mode = process.argv.includes("--mode=codex") ? "codex" : "antigravity";

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

const SECRET_FILE = /(^|\/)\.env\.(local|production\.local|registration-code\.txt)$/;
const GENERATED_FILE =
  /(^|\/)(src\/client\/tailwind\.generated\.css|public\/app\.(js|css)|demo\/public\/app\.(js|css))$/;
const EXISTING_MIGRATION = /(^|\/)prisma\/migrations\/[^/]+\/migration\.sql$/;

function respond(decision, reason) {
  if (mode === "antigravity") {
    const out = reason ? { decision, reason } : { decision };
    process.stdout.write(JSON.stringify(out));
    process.exit(0);
  }
  if (decision === "deny") {
    process.stderr.write((reason || "Blocked by HissaNest file guard.") + "\n");
    process.exit(2);
  }
  process.exit(0);
}

try {
  const raw = await readStdin();
  const payload = raw ? JSON.parse(raw) : {};
  const toolName = payload.toolCall?.name ?? payload.tool_name ?? "";
  const filePath = String(
    payload.toolCall?.args?.Path ?? payload.tool_input?.file_path ?? "",
  ).replace(/\\/g, "/");

  if (!filePath) respond("allow");

  if (SECRET_FILE.test(filePath)) {
    respond(
      "deny",
      "Blocked: never edit local secret files (.env.local, .env.production.local, .env.registration-code.txt).",
    );
  }
  if (GENERATED_FILE.test(filePath)) {
    respond(
      "ask",
      "This is a generated bundle artifact. Rebuild with `npm run build` (or `npm run build:demo`) instead of hand-editing.",
    );
  }
  if (toolName === "edit_file" && EXISTING_MIGRATION.test(filePath)) {
    respond(
      "ask",
      "Existing SQL migrations are immutable once applied. Create a new numbered migration instead unless this migration is still uncommitted.",
    );
  }
  respond("allow");
} catch {
  if (mode === "antigravity") process.stdout.write("{}");
  process.exit(0);
}
