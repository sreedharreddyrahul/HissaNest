import { readFileSync } from "node:fs";
import { postgres } from "../src/server/db.ts";
const url = process.env.PRISMA_CONNECTION_STRING;
if (!url || process.argv[2] !== "--create-hissanest")
  throw Error("Requires a PostgreSQL URL and --create-hissanest");
const { tx, pool } = postgres(url);
try {
  const sql = readFileSync(
    "prisma/migrations/001_hissanest/migration.sql",
    "utf8",
  );
  await tx(async (q) => {
    const current = await q(
      "SELECT 1 FROM pg_namespace WHERE nspname='hissanest'",
    );
    if (current.length) throw Error("Existing schema");
    await q(sql);
    const [result] = await q(
      "SELECT count(*) AS n FROM information_schema.tables WHERE table_schema='hissanest'",
    );
    if (Number(result.n) !== 15) throw Error("Unexpected table count");
  });
  console.log("HissaNest schema created. Verified 15 tables.");
} catch {
  console.error(
    "Installation failed. Check schema existence, permissions and TLS settings before retrying.",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
