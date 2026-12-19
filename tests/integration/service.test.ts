import {
  responses,
  failure,
  type StayRequest,
} from "../../src/contracts/stay.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { service } from "../../src/server/service.ts";
import type { Transaction } from "../../src/server/db.ts";
test("Open registration, sessions, Stay boundaries, one-use invitations and calendar transactions", async () => {
  const db = new PGlite();
  try {
    await db.transaction(async (t) => {
      await t.exec(
        readFileSync("prisma/migrations/001_hissanest/migration.sql", "utf8"),
      );
    });
    await db.exec(
      readFileSync("prisma/migrations/003_merchants/migration.sql", "utf8"),
    );
    for (const folder of [
      "004_expense_kinds",
      "005_service_catalogue",
      "006_other_merchant",
    ]) {
      await db.exec(
        readFileSync("prisma/migrations/" + folder + "/migration.sql", "utf8"),
      );
    }
    await db.exec("SET search_path TO hissanest");
    const tx: Transaction = (work) =>
      db.transaction((t) =>
        work(async (s, v) => {
          try {
            return (await t.query<Record<string, any>>(s, v)).rows;
          } catch (e) {
            console.log((e as Error).message);
            throw e;
          }
        }),
      );
    const origin = "https://example.test";
    const handle = service(tx, origin);
    async function call(
      actor: string,
      action: StayRequest["action"],
      args = {},
      expected = 200,
      from = origin,
    ) {
      const r = await handle(
        new Request(origin + "/api/stay", {
          method: "POST",
          headers: {
            origin: from,
            "x-hissanest": "1",
            "content-type": "application/json",
            cookie: "__Host-sid=" + actor,
          },
          body: JSON.stringify({ action, ...args }),
        }),
      );
      assert.equal(r.status, expected, action + " as " + actor);
      const body = await r.json();
      if (r.ok) responses[action].parse(body);
      else assert.deepEqual(failure.parse(body), { error: expected });
      return body;
    }
    for (const actor of ["admin", "guest", "other"]) {
      await tx((q) =>
        q(
          `WITH a AS (INSERT INTO "Account" (subject) VALUES ($1) RETURNING id) INSERT INTO "Session" SELECT $2,id,now()+interval '1 day' FROM a`,
          [
            actor,
            createHash("sha256")
              .update(origin + "|" + actor)
              .digest("hex"),
          ],
        ),
      );
    }
    const previewOrigin = "https://another.test";
    const preview = service(tx, previewOrigin);
    const crossHost = await preview(
      new Request(previewOrigin + "/api/stay", {
        method: "POST",
        headers: {
          origin: previewOrigin,
          "content-type": "application/json",
          "x-hissanest": "1",
          cookie: "__Host-sid=admin",
        },
        body: JSON.stringify({ action: "list" }),
      }),
    );
    assert.equal(crossHost.status, 401);
    await call("", "list", {}, 401);
    await call("admin", "read", { stay: "invalid" }, 400);
    await call("admin", "list", {}, 403, "https://elsewhere.test");
    await call("", "restoreStart", {}, 401);
    await call("admin", "restoreStart", {}, 403);
    await call("", "googleStart", { intent: "continue" }, 403);
    const { id: stay } = await call("admin", "create", {
      name: "Test",
      locality: "Test",
      person: "Me",
      date: "2028-02-01",
    });
    await call("admin", "list");
    const month = "2028-02-01",
      fields = { stay, month };
    const add = { stay, person: "Dev", role: "OWNER", date: "2028-02-16" };
    const original = await call("admin", "add", add);
    const pending = (await call("admin", "read", fields)).members[1];
    const expired = await call("admin", "invite", { stay, member: pending.id });
    await tx((q) => q(`UPDATE "Invite" SET expires=now()-interval '1 minute'`));
    await call("", "preview", expired, 403);
    await call("guest", "join", expired, 403);
    const { code } = await call("admin", "invite", {
      stay,
      member: pending.id,
    });
    await call("", "preview", original, 403);
    assert.deepEqual(await call("", "preview", { code }), {
      stay: "Test",
      inviter: "Me",
      person: "Dev",
    });
    await call("", "join", { code }, 401);
    await call("admin", "join", { code }, 409);
    await call("guest", "join", original, 403);
    await call("guest", "read", fields, 403);
    await call("guest", "join", { code });
    await call("other", "join", { code }, 403);
    await call("", "preview", { code }, 403);
    await call("guest", "add", add, 403);
    const past = { stay, month: "2025-04-01" };
    await tx((q) =>
      q('UPDATE "MembershipPeriod" SET "startsOn"=$1 WHERE "stayId"=$2', [
        past.month,
        stay,
      ]),
    );
    const people = (await call("admin", "read", past)).members.map(
      (m: { id: string }) => m.id,
    );
    const bill = {
      ...past,
      title: "Rent",
      amount: 10001,
      kind: "RENT",
      merchant: { id: "rent" },
      date: "2025-04-10",
      participants: people,
      revision: 0,
    };
    await call("", "listMerchants", {}, 401);
    const lookup = await call("admin", "listMerchants");
    assert.equal(lookup.merchants.length, 39);
    const other = {
      ...bill,
      month: "2025-06-01",
      date: "2025-06-10",
      title: "Local shop",
      kind: "OTHER",
      merchant: { id: "other" },
      participants: [people[1]],
    };
    await call("admin", "expense", other);
    const [savedOther] = (
      await call("guest", "read", { stay, month: other.month })
    ).expenses;
    assert.equal(savedOther.merchant.name, "Other");
    assert.equal(savedOther.kind, "OTHER");
    assert.deepEqual(savedOther.shares, { [people[1]]: other.amount });
    const tagged = {
      ...bill,
      month: "2025-05-01",
      date: "2025-05-12",
      kind: "FOOD",
      merchant: { id: "swiggy" },
    };
    await call(
      "admin",
      "expense",
      { ...tagged, merchant: { id: "unknown" } },
      400,
    );
    await call(
      "admin",
      "expense",
      { ...tagged, merchant: { id: "swiggy", name: "Other" } },
      400,
    );
    await call("admin", "expense", { ...tagged, merchant: null }, 400);
    await call(
      "admin",
      "expense",
      { ...tagged, merchant: { id: "bescom" } },
      400,
    );
    await call("admin", "expense", tagged);
    const period = { stay, month: tagged.month };
    const first = (await call("guest", "read", period)).expenses[0];
    assert.equal(first.merchant.name, "Swiggy");
    const update = {
      ...period,
      expense: first.id,
      revision: 1,
      merchant: { id: "zomato" },
    };
    await call("guest", "setExpenseMerchant", update, 403);
    await call(
      "admin",
      "setExpenseMerchant",
      { ...update, merchant: { id: "rent" } },
      403,
    );
    await call("admin", "setExpenseMerchant", update);
    await call("admin", "setExpenseMerchant", update, 409);
    const next = (await call("admin", "read", period)).expenses[0];
    assert.deepEqual(next.shares, first.shares);
    assert.equal(next.merchant.name, "Zomato");
    await call(
      "admin",
      "setExpenseMerchant",
      {
        ...update,
        merchant: null,
        revision: 2,
      },
      400,
    );
    assert.equal(
      (await call("admin", "read", period)).expenses[0].merchant.name,
      "Zomato",
    );
    await call("other", "expense", bill, 403);
    await call("admin", "expense", { ...bill, participants: [people[0]] }, 409);
    await call("admin", "expense", bill);
    await call("admin", "expense", bill, 409);
    const entry = (await call("guest", "read", past)).expenses[0];
    assert.equal(entry.amount, 10001);
    assert.equal(entry.shares[people[0]] + entry.shares[people[1]], 10001);
    const del = { ...past, expense: entry.id, revision: 1 };
    await call("guest", "removeExpense", del, 403);
    await call("admin", "removeExpense", del);
    await call("admin", "expense", { ...bill, revision: 2 });
    await call("guest", "finalize", { ...past, revision: 3 }, 403);
    await call("admin", "finalize", { ...past, revision: 3 });
    const closed = await call("guest", "read", past);
    assert.equal(closed.locked, true);
    await call(
      "admin",
      "setExpenseMerchant",
      {
        ...past,
        revision: 4,
        expense: closed.expenses[0].id,
        merchant: { id: "blinkit" },
      },
      409,
    );
    assert.equal(closed.transfers[0].amount, entry.shares[people[1]]);
    assert.equal(closed.transfers[0].paid, false);
    await call("admin", "expense", { ...bill, revision: 4 }, 409);
    await call("admin", "settle", { ...past, revision: 4 }, 403);
    await call("guest", "settle", { ...past, revision: 4 });
    const settled = await call("admin", "read", past);
    assert.equal(closed.transfers[0].settledAt, null);
    assert.equal(settled.transfers[0].paid, true);
    assert.ok(Date.parse(settled.transfers[0].settledAt));
    await call("guest", "settle", { ...past, revision: 4 });
    const retry = await call("guest", "read", past);
    assert.deepEqual(retry.transfers, settled.transfers);
    assert.deepEqual(retry.expenses, closed.expenses);
    await tx((q) =>
      q(
        'UPDATE "MembershipPeriod" SET "startsOn"=$1 WHERE "stayId"=$2 AND "memberId"=$3',
        ["2028-02-16", stay, people[1]],
      ),
    );
    const data = {
      ...fields,
      revision: 0,
      days: "-".repeat(15) + "H".repeat(13) + "A",
    };
    await call("guest", "save", { ...data, days: "H".repeat(29) }, 400);
    await call("other", "save", data, 403);
    await call("guest", "save", data);
    await call("guest", "save", data, 409);
    const view = await call("guest", "read", fields);
    assert.equal(view.revision, 1);
    assert.equal(view.members[0].dates, undefined);
    const peer = await call("admin", "read", fields);
    assert.equal(peer.members[1].dates, undefined);
    assert.equal(peer.members[1].home, 13);
    assert.equal(peer.members[1].away, 1);
    assert.ok(view.members[1].dates.includes("29A"));
    await call("guest", "save", {
      ...data,
      revision: 1,
      days: "-".repeat(15) + "A" + "?".repeat(13),
    });
    const changed = await call("guest", "read", fields);
    assert.equal(changed.members[1].dates, "16A");
    assert.equal(changed.revision, 2);
    await call(
      "guest",
      "save",
      { ...data, revision: 2, days: "H".repeat(29) },
      400,
    );
    assert.equal((await call("guest", "read", fields)).revision, 2);
    const december = {
      stay,
      month: "2028-12-01",
      revision: 0,
      days: "H".repeat(31),
    };
    await call("admin", "save", { ...december, revision: 2 }, 409);
    await call("admin", "save", december);
    const full = await call("admin", "read", december);
    assert.equal(full.members[0].dates.split(",").length, 31);
    await tx((q) => q(`UPDATE "StayMonth" SET status='FINALIZED'`));
    await call("guest", "save", { ...data, revision: 2 }, 409);
    await call("guest", "logout");
    await call("guest", "list", {}, 401);
  } finally {
    await db.close();
  }
});
