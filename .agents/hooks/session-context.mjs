import { execFileSync } from "node:child_process";

const mode = process.argv.includes("--mode=codex") ? "codex" : "antigravity";

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function gitSummary(cwd) {
  try {
    const branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    }).trim();
    const status = execFileSync("git", ["status", "--short"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    }).trim();
    const dirtyCount = status ? status.split("\n").length : 0;
    return { branch, dirtyCount };
  } catch {
    return null;
  }
}

try {
  const raw = await readStdin();
  const payload = raw ? JSON.parse(raw) : {};
  const cwd = payload.cwd || payload.workspacePaths?.[0] || process.cwd();
  const git = gitSummary(cwd);

  const lines = [
    "HissaNest context: ADR 0 contract-first/test-first, SQL migrations in prisma/migrations/ are authoritative (never prisma db push), money in integer INR paise, dates in Asia/Kolkata.",
  ];
  if (git) {
    lines.push(
      `Git state: branch '${git.branch}' with ${git.dirtyCount} uncommitted path(s). Avoid reverting unrelated WIP.`,
    );
  }
  lines.push("Project skills available in .agents/skills/.");
  const message = lines.join(" ");

  if (mode === "antigravity") {
    process.stdout.write(
      JSON.stringify({
        injectSteps: [{ systemMessage: { systemMessage: message } }],
      }),
    );
  } else {
    process.stdout.write(message + "\n");
  }
} catch {
  if (mode === "antigravity") process.stdout.write("{}");
}
process.exit(0);
