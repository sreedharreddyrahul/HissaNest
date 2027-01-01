import { test } from "node:test";
import assert from "node:assert/strict";
import { postgres } from "../../src/server/db.ts";

test("pooled connections apply the statement timeout inside each transaction", async () => {
  const { pool, tx } = postgres("postgres://localhost/test");
  const commands: string[] = [];
  Object.assign(pool, {
    connect: async () => ({
      query: async (sql: string) => {
        commands.push(sql);
        return { rows: [] };
      },
      release() {},
    }),
  });
  await tx((q) => q("SELECT 1"));
  assert.equal(pool.options.statement_timeout, undefined);
  assert.match(commands[0], /^BEGIN;.*SET LOCAL statement_timeout = '10s'/);
  assert.deepEqual(commands.slice(1), ["SELECT 1", "COMMIT"]);
});
