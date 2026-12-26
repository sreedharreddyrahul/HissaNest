import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { pruneAudit } from "../../src/server/retention.ts";
import type { Query } from "../../src/server/db.ts";

test("audit expiry keeps two calendar months in India across New Year and leap day", async () => {
  const db = new PGlite();
  const q: Query = async (sql, values) =>
    (await db.query<Record<string, any>>(sql, values)).rows;
  try {
    await db.exec(`
      SET TIME ZONE 'America/New_York';
      CREATE SCHEMA hissanest;
      CREATE TABLE hissanest.audit_event (happened timestamptz);
      INSERT INTO hissanest.audit_event VALUES
        ('2023-11-30 18:29:59.999999Z'), ('2023-11-30 18:30Z'),
        ('2024-01-01 00:00Z'), ('2024-02-29 12:00Z'), ('2024-03-01 00:00Z');
    `);
    const run = (date: string) => pruneAudit(q, new Date(date));
    assert.equal(await run("2023-12-31T18:29:59Z"), 0);
    assert.equal(await run("2023-12-31T18:30:00Z"), 1);
    assert.equal(await run("2024-01-05T00:00:00Z"), 0);
    assert.equal(await run("2024-03-31T18:29:59Z"), 2);
    assert.equal(await run("2024-03-31T18:30:00Z"), 1);
    assert.equal((await q("SELECT * FROM hissanest.audit_event")).length, 1);
  } finally {
    await db.close();
  }
});
