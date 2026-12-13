import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { postgres } from "../src/server/db.ts";
import { service } from "../src/server/service.ts";

const url = process.env.PRISMA_CONNECTION_STRING;
if (!url) throw Error("Missing PRISMA_CONNECTION_STRING");
const { tx, pool } = postgres(url);
const rollback = new Error("Rollback successful smoke test");
const subject = randomUUID();
try {
  await tx(async (q) => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const expected = [...schema.matchAll(/^model (\w+)/gm)]
      .map((m) => m[1])
      .sort();
    const tables = await q(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='hissanest' AND table_type='BASE TABLE'",
    );
    assert.deepEqual(tables.map((t) => t.table_name).sort(), expected);
    const constraints = await q(
      `SELECT contype,count(*)::int AS n FROM pg_constraint WHERE connamespace='hissanest'::regnamespace AND convalidated GROUP BY contype`,
    );
    const counts = Object.fromEntries(constraints.map((r) => [r.contype, r.n]));
    assert.equal(counts.p, 15);
    assert.equal(counts.f, 16);
    const enums = await q(
      "SELECT typname FROM pg_type WHERE typnamespace='hissanest'::regnamespace AND typtype='e'",
    );
    assert.deepEqual(
      enums.map((e) => e.typname).sort(),
      [...schema.matchAll(/^enum (\w+)/gm)].map((m) => m[1]).sort(),
    );
    console.log(
      tables.length,
      "models,",
      counts.p,
      "primary keys,",
      counts.f,
      "foreign keys,",
      enums.length,
      "enums,",
      counts.c,
      "checks",
    );
    const origin = "http://localhost:4391";
    const sid = randomUUID();
    await q(
      `WITH a AS (INSERT INTO "Account"(subject) VALUES ($1) RETURNING id) INSERT INTO "Session" SELECT $2,id,now()+interval '1 minute' FROM a`,
      [
        subject,
        createHash("sha256")
          .update(origin + "|" + sid)
          .digest("hex"),
      ],
    );
    const handle = service((work) => work(q), origin, null);
    async function call(action: string, data = {}) {
      const r = await handle(
        new Request(origin + "/api/stay", {
          method: "POST",
          headers: {
            origin,
            "x-hissanest": "1",
            "content-type": "application/json",
            cookie: "prisma-sid=" + sid,
          },
          body: JSON.stringify({ action, ...data }),
        }),
      );
      assert.equal(r.status, 200, action);
      return r.json();
    }
    const { id: stay } = await call("create", {
      name: "Temporary check",
      locality: "Test",
      person: "Test",
      date: "2028-02-16",
    });
    const month = "2028-02-01";
    await call("save", {
      stay,
      month,
      days: "-".repeat(15) + "H".repeat(13) + "A",
      revision: 0,
    });
    const view = await call("read", { stay, month });
    assert.equal(view.revision, 1);
    assert.ok(view.members[0].dates.includes("29A"));
    const ledgerStay = (
      await call("create", {
        name: "Ledger test",
        person: "Test",
        locality: "Example",
        date: "2025-01-01",
      })
    ).id;
    const ledger = { stay: ledgerStay, month: "2025-01-01" };
    const resident = (await call("read", ledger)).members[0];
    const bill = {
      ...ledger,
      participants: [resident.id],
      kind: "WIFI",
      title: "Test",
      amount: 19999,
      date: "2025-01-01",
    };
    await call("expense", { ...bill, revision: 0 });
    const first = (await call("read", ledger)).expenses[0];
    assert.equal(first.shares[resident.id], 19999);
    await call("removeExpense", { ...ledger, expense: first.id, revision: 1 });
    await call("expense", { ...bill, revision: 2 });
    await call("finalize", { ...ledger, revision: 3 });
    const closed = await call("read", ledger);
    assert.equal(closed.locked, true);
    assert.equal(closed.transfers.length, 0);
    throw rollback;
  });
} catch (e) {
  if (e === rollback) {
    const rows = await tx((q) =>
      q('SELECT 1 FROM "Account" WHERE subject=$1', [subject]),
    );
    assert.equal(rows.length, 0);
    console.log(
      "Stay, availability, expense, finalization and rollback verified.",
    );
  } else {
    console.error(
      "Verification failed",
      e instanceof assert.AssertionError
        ? e.message.slice(0, 150)
        : (e as any)?.code,
    );
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
