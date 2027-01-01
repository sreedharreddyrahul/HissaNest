import { alertCount, reconcileAlerts } from "../../src/server/alerts.ts";
import { execute } from "../../src/server/tools.ts";
import sharp from "sharp";
import {
  responses,
  failure,
  type NestRequest,
} from "../../src/contracts/nest.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { service } from "../../src/server/service.ts";
import type { Transaction } from "../../src/server/db.ts";
test("Open registration, sessions, Nest boundaries, one-use invitations and calendar transactions", async (context) => {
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
      "007_settlements",
      "008_profile_photos",
      "009_entertainment_kinds",
      "010_entertainment_merchants",
      "012_nest_roles",
      "013_history",
      "015_budgets",
      "016_emergency_contacts",
      "017_nest_staff",
      "018_staff_merchant",
      "019_nest_alerts",
      "020_bill_kinds",
      "021_bills",
      "022_electricity_providers",
      "023_settlement_view",
      "024_rolling_settlements",
      "025_perf_security_hardening",
      "026_server_policy",
    ]) {
      await db.exec(
        readFileSync("prisma/migrations/" + folder + "/migration.sql", "utf8"),
      );
    }
    await db.exec("SET search_path TO hissanest");
    let statements: string[] | undefined;
    const tx: Transaction = (work) =>
      db.transaction((t) =>
        work(async (s, v) => {
          try {
            statements?.push(s);
            return (await t.query<Record<string, any>>(s, v)).rows;
          } catch (e) {
            console.log((e as Error).message);
            throw e;
          }
        }),
      );
    const checkedAlerts = (stay: string, day: string) =>
      tx(async (q) => {
        const before = await alertCount(q, stay, day);
        const rows = await reconcileAlerts(q, stay, day);
        assert.equal(before.count, rows.filter((a) => !a.resolved).length);
        return rows;
      });
    // Seed historical immutable months without exposing a finalization action.
    async function archive({
      stay,
      month,
      revision,
    }: {
      stay: string;
      month: string;
      revision: number;
    }) {
      const rows = await db.query(
        `UPDATE "StayMonth" SET status='FINALIZED',"finalizedAt"=now(),revision=revision+1 WHERE "stayId"=$1 AND month=$2 AND revision=$3 RETURNING month`,
        [stay, month, revision],
      );
      assert.equal(rows.rows.length, 1);
    }
    const origin = "https://example.test";
    const handle = service(tx, origin);
    async function call(
      actor: string,
      action: NestRequest["action"],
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
    for (const actor of ["admin", "guest", "other", "visitor"]) {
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
    await call("", "getProfilePhoto", {}, 401);
    await call("", "setProfilePhoto", { photo: null }, 401);
    const thumbnail = async (width: number, background: string) =>
      (
        await sharp({ create: { width, height: 192, channels: 3, background } })
          .jpeg()
          .toBuffer()
      ).toString("base64");
    const photo = await thumbnail(192, "purple");
    await call("guest", "setProfilePhoto", { photo, account: "admin" }, 400);
    const saved = await call("guest", "setProfilePhoto", { photo });
    const meta = await sharp(Buffer.from(saved.photo, "base64")).metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.width, 192);
    assert.equal(meta.height, 192);
    assert.deepEqual(await call("admin", "getProfilePhoto"), { photo: null });
    for (const invalid of [
      "bad!",
      "YWJj",
      "a".repeat(31000),
      await thumbnail(191, "white"),
      saved.photo,
    ])
      await call("guest", "setProfilePhoto", { photo: invalid }, 400);
    assert.deepEqual(await call("guest", "getProfilePhoto"), saved);
    const replaced = await call("guest", "setProfilePhoto", {
      photo: await thumbnail(192, "orange"),
    });
    assert.notEqual(replaced.photo, saved.photo);
    assert.deepEqual(await call("guest", "getProfilePhoto"), replaced);
    await call("guest", "setProfilePhoto", { photo: null });
    assert.deepEqual(await call("guest", "getProfilePhoto"), { photo: null });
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
    const add = { stay, person: "Dev", role: "MEMBER", date: "2028-02-16" };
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
    assert.equal(lookup.merchants.length, 59);
    const ticketing = ["District", "BookMyShow"];
    const subscriptions = [
      "JioHotstar",
      "Netflix",
      "Prime Video",
      "ZEE5",
      "Sony LIV",
      "Apple TV",
      "YouTube Premium",
      "Spotify",
    ];
    for (const name of [...ticketing, ...subscriptions]) {
      const item = lookup.merchants.find(
        (m: { name: string }) => m.name === name,
      );
      assert.equal(
        item.suggestedKind,
        ticketing.includes(name) ? "ENTERTAINMENT" : "SUBSCRIPTIONS",
      );
      const icon = await sharp(
        readFileSync("public/merchants/" + item.iconKey + ".jpg"),
      ).metadata();
      assert.equal(icon.format, "jpeg");
    }
    const stream = {
      ...bill,
      month: "2025-09-01",
      date: "2025-09-02",
      title: "Netflix",
      merchant: { id: "netflix" },
      kind: "SUBSCRIPTIONS",
      participants: [people[1]],
    };
    await call("admin", "expense", { ...stream, kind: "ENTERTAINMENT" }, 400);
    await call("admin", "expense", stream);
    await call("admin", "expense", {
      ...stream,
      revision: 1,
      title: "Tickets",
      kind: "ENTERTAINMENT",
      merchant: { id: "district" },
      participants: people,
    });
    const leisure = (await call("guest", "read", { stay, month: stream.month }))
      .expenses;
    assert.deepEqual(
      leisure.find((e: { kind: string }) => e.kind === "SUBSCRIPTIONS").shares,
      { [people[1]]: stream.amount },
    );
    assert.equal(
      leisure.find((e: { kind: string }) => e.kind === "ENTERTAINMENT").merchant
        .name,
      "District",
    );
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
    await call(
      "admin",
      "expense",
      {
        ...tagged,
        split: { mode: "amount", values: { [people[0]]: tagged.amount + 1 } },
      },
      400,
    );
    await call("admin", "expense", {
      ...tagged,
      split: { mode: "percentage", values: { [people[0]]: 2500 } },
    });
    const period = { stay, month: tagged.month };
    const first = (await call("guest", "read", period)).expenses[0];
    assert.equal(first.shares[people[0]], 2500);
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
    assert.equal((await call("admin", "read", past)).settlementOpen, true);
    await archive({ ...past, revision: 3 });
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
    assert.deepEqual(closed.outstandingMonths, [
      past.month,
      "2025-05-01",
      "2025-06-01",
      "2025-09-01",
    ]);
    const partial = {
      ...past,
      revision: 4,
      to: people[0],
      amount: 1000,
      expenses: [],
    };
    await call("admin", "recordPayment", partial, 403);
    await call("guest", "recordPayment", { ...partial, amount: 0 }, 400);
    await call("guest", "recordPayment", { ...partial, to: people[1] }, 403);
    await call(
      "guest",
      "recordPayment",
      { ...partial, month: other.month },
      409,
    );
    await call("guest", "recordPayment", partial);
    await call("guest", "recordPayment", partial, 409);
    const progress = (await call("guest", "read", past)).transfers[0];
    assert.equal(progress.paid, false);
    assert.equal(progress.receipts[0].amount, 1000);
    assert.deepEqual(progress.receipts[0].expenses, []);
    await call("guest", "settle", { ...past, revision: 5 });
    const settled = await call("guest", "read", past);
    assert.equal(closed.transfers[0].settledAt, null);
    assert.equal(settled.transfers[0].paid, true);
    assert.ok(Date.parse(settled.transfers[0].settledAt));
    await call("guest", "settle", { ...past, revision: 4 });
    const retry = await call("guest", "read", past);
    assert.deepEqual(retry.transfers, settled.transfers);
    assert.deepEqual(retry.expenses, closed.expenses);
    const july = { stay, month: "2025-07-01" };
    for (const [revision, amount] of [30000, 15000, 20000, 5000].entries())
      await call("admin", "expense", {
        ...other,
        ...july,
        date: "2025-07-10",
        revision,
        amount,
      });
    await archive({ ...july, revision: 4 });
    const bills = (await call("guest", "read", july)).expenses;
    const id = bills.find((e: { amount: number }) => e.amount === 30000).id;
    const pick = {
      ...partial,
      ...july,
      revision: 5,
      amount: 30000,
      expenses: [id],
    };
    await call("guest", "recordPayment", { ...pick, amount: 1 }, 400);
    await call("guest", "recordPayment", { ...pick, expenses: [id, id] }, 400);
    await call("guest", "recordPayment", pick);
    await call("guest", "recordPayment", { ...pick, revision: 6 }, 409);
    const selected = (await call("admin", "read", july)).transfers[0];
    assert.deepEqual(selected.receipts[0].expenses, [id]);
    assert.equal(selected.paid, false);
    await call(
      "guest",
      "recordPayment",
      {
        ...partial,
        ...july,
        revision: 6,
        amount: 70000,
      },
      400,
    );
    await call("guest", "recordPayment", {
      ...partial,
      ...july,
      revision: 6,
      amount: 40000,
    });
    await db.query(
      `UPDATE "Settlement" SET surplus=30000,remaining=30000 WHERE "stayId"=$1 AND month=$2 AND "appliedPaise"=40000`,
      [stay, july.month],
    );
    const cleared = (await call("guest", "read", july)).transfers[0];
    assert.equal(cleared.paid, true);
    const august = { stay, month: "2025-08-01" };
    assert.equal(
      (await call("guest", "read", august)).credits[0].amount,
      30000,
    );
    await call("admin", "expense", {
      ...other,
      ...august,
      date: "2025-08-01",
      amount: 40000,
    });
    await archive({ ...august, revision: 2 });
    const suggested = await call("guest", "getBudgets", {
      stay,
      month: "2025-09-01",
    });
    // June, July and August contain only single-person shares. Settlements and credits do not count.
    assert.equal(suggested.Nest.suggestedPaise, null);
    assert.equal(
      suggested.Personal.suggestedPaise,
      Math.round((10001 + 70000 + 40000) / 3),
    );
    const rolled = await call("guest", "read", august);
    assert.equal(rolled.transfers[0].receipts[0].amount, 30000);
    assert.equal(rolled.transfers[0].receipts[0].origin, july.month);
    assert.equal(rolled.transfers[0].paid, false);
    assert.deepEqual(rolled.credits, []);
    assert.deepEqual(rolled.outstandingMonths, [
      "2025-05-01",
      "2025-06-01",
      august.month,
      "2025-09-01",
    ]);
    // Simulate a legacy settled statement with no payment rows and rerun the offline migration.
    await db.query('DELETE FROM "Settlement" WHERE month=$1', [past.month]);
    const migration = readFileSync(
      "prisma/migrations/007_settlements/migration.sql",
      "utf8",
    );
    await db.exec(migration);
    await db.exec(migration);
    const legacy = (await call("guest", "read", past)).transfers[0];
    assert.equal(legacy.paid, true);
    assert.equal(legacy.receipts.length, 1);
    assert.equal(legacy.receipts[0].amount, legacy.amount);
    delete cleared.receipts.find((r: any) => r.surplus).reversibleId;
    assert.deepEqual((await call("guest", "read", july)).transfers, [cleared]);
    assert.deepEqual(
      (await call("guest", "read", august)).transfers,
      rolled.transfers,
    );
    // The original "guest" fixture is a resident. "visitor" joins as a visitor.
    const scope = { stay, month: "2025-11-01" };
    const visitor = await call("admin", "add", {
      stay,
      person: "Visitor",
      role: "GUEST",
      date: scope.month,
    });
    const visitorId = (await call("admin", "read", scope)).members.find(
      (m: { role: string }) => m.role === "GUEST",
    ).id;
    const target = { stay, member: visitorId };
    const contact = {
      name: "Test contact",
      relationship: "Cousin",
      phone: "+12025550129",
    };
    const change = { ...target, contact };
    await call("admin", "saveContact", change, 403);
    await call("visitor", "join", visitor);
    await call("", "getContact", target, 401);
    assert.equal(await call("admin", "getContact", target), null);
    for (const phone of [
      "123",
      "+91987654321",
      "+911111111111",
      "+999123456789",
    ]) {
      await call(
        "visitor",
        "saveContact",
        { ...target, contact: { ...contact, phone } },
        400,
      );
    }
    await call("visitor", "saveContact", change);
    assert.deepEqual(await call("guest", "getContact", target), contact);
    assert.deepEqual(await call("visitor", "contactStatus", { stay }), [
      { member: visitorId, saved: true },
    ]);
    await call("visitor", "getContact", { stay, member: people[0] }, 403);
    await call("visitor", "saveContact", { ...change, member: people[0] }, 403);
    await call("guest", "saveContact", change, 403);
    await call("guest", "deleteContact", target, 403);
    await call("other", "getContact", target, 403);
    await call("admin", "saveContact", {
      ...target,
      contact: { ...contact, name: "Updated" },
    });
    assert.equal((await call("visitor", "getContact", target)).name, "Updated");
    await call("visitor", "deleteContact", target);
    assert.equal(await call("guest", "getContact", target), null);
    await call("admin", "saveContact", change);
    const events = (await call("admin", "history", { stay })).filter(
      (e: any) => e.entity === "EmergencyContact",
    );
    assert.deepEqual(
      events.map((e: any) => e.operation),
      ["INSERT", "DELETE", "UPDATE", "INSERT"],
    );
    assert.ok(events.every((e: any) => e.before === null && e.after === null));
    assert.ok(
      !JSON.stringify(await call("admin", "read", scope)).includes(
        contact.phone,
      ),
    );
    await call("admin", "changeRole", { ...target, role: "MEMBER" });
    await call("visitor", "getContact", { stay, member: people[0] });
    await call("admin", "changeRole", { ...target, role: "GUEST" });
    await call("visitor", "getContact", { stay, member: people[0] }, 403);
    // "guest" is a resident in this fixture. "visitor" is a real guest.
    {
      const payroll = { stay, month: "2026-01-01" };
      const profile = {
        name: "Test employee",
        roles: ["Cooking", "Cleaning"],
        phone: "+12025550129",
        days: [1, 2],
        hours: "Morning",
        due: 31,
        method: "UPI",
        notes: "Private note",
      };
      const hire = {
        stay,
        start: payroll.month,
        profile,
        amount: 50000,
        first: 40001,
      };
      await call("visitor", "staffList", payroll, 403);
      await call("other", "staffDue", payroll, 403);
      await call("guest", "staffAdd", hire, 403);
      await call("admin", "staffAdd", hire);
      const staffRows = () => call("guest", "staffList", payroll);
      const [person] = await staffRows();
      await call("visitor", "listAlerts", { stay }, 403);
      await call("other", "getAlertCount", { stay }, 403);
      const alerts = () => call("guest", "listAlerts", { stay });
      const january = async () =>
        (await alerts()).find(
          (a: { period: string }) => a.period === payroll.month,
        );
      assert.equal(await january(), undefined);
      await db.query(`UPDATE "NestStaff" SET "alertsFrom"=$1 WHERE id=$2`, [
        payroll.month,
        person.id,
      ]);
      const asOf = (day: string) => checkedAlerts(stay, day);
      assert.deepEqual(await asOf("2026-01-30"), []);
      assert.equal(
        (await asOf("2026-01-31")).find((a) => a.kind === "salary")?.daysLate,
        0,
      );
      assert.equal((await asOf("2026-02-28"))[1].due, "2026-02-28");
      assert.equal((await asOf("2026-02-28")).length, 2);
      assert.equal((await january()).pending, 40001);
      statements = [];
      const badge = await call("admin", "getAlertCount", { stay });
      assert.ok(
        !statements.some((s) => /FOR UPDATE|INSERT INTO|DELETE FROM/i.test(s)),
      );
      statements = undefined;
      assert.equal(
        badge.count,
        (await alerts()).filter((a: { resolved: boolean }) => !a.resolved)
          .length,
      );
      const key = { stay, staff: person.id },
        edit = { ...key, version: 1 };
      await call(
        "guest",
        "staffRevise",
        { ...edit, month: "2098-01-01", amount: 60000 },
        403,
      );
      await call("admin", "staffRevise", {
        ...edit,
        month: "2098-01-01",
        amount: 60000,
      });
      await call("admin", "staffEdit", { ...edit, profile }, 409);
      await call("guest", "staffMark", {
        ...key,
        date: payroll.month,
        status: "Leave",
      });
      assert.equal((await staffRows())[0].attendance[payroll.month], "Leave");
      assert.deepEqual(await call("admin", "staffDue", payroll), {
        count: 1,
        pending: 40001,
      });
      const payment = {
        ...payroll,
        staff: person.id,
        version: 2,
        date: "2026-01-02",
        revision: 0,
        participants: people,
        amount: 20000,
        outstanding: 40001,
        method: "Cash",
      };
      await call("visitor", "staffPay", payment, 403);
      await call(
        "guest",
        "staffPay",
        { ...payment, participants: [...people, visitorId] },
        409,
      );
      await call("guest", "staffPay", {
        ...payment,
        split: { mode: "amount", values: { [people[0]]: 7317 } },
      });
      assert.equal((await january()).pending, 20001);
      await call("guest", "staffPay", payment, 409);
      await call(
        "admin",
        "staffPay",
        { ...payment, revision: 1, amount: 20002, outstanding: 20001 },
        409,
      );
      const [expense] = (await call("guest", "read", payroll)).expenses;
      assert.equal(expense.kind, "STAFF_SALARY");
      assert.equal(expense.shares[people[0]], 7317);
      const change = {
        ...payroll,
        editId: expense.id,
        revision: 1,
        participants: people,
        kind: expense.kind,
        merchant: { id: "staff-salary" },
        date: expense.date,
        title: "Salary",
      };
      await call("guest", "expense", { ...change, amount: 40002 }, 409);
      await call("guest", "expense", { ...change, amount: 23000 });
      assert.equal((await staffRows())[0].payments[0].amount, 23000);
      assert.equal((await january()).pending, 17001);
      await call("guest", "removeExpense", {
        ...payroll,
        expense: expense.id,
        revision: 2,
      });
      assert.equal((await staffRows())[0].payments.length, 0);
      assert.equal((await january()).pending, 40001);
      await call("guest", "staffPay", {
        ...payment,
        revision: 3,
        amount: 40001,
      });
      await archive({ ...payroll, revision: 4 });
      assert.equal((await january()).resolved, true);
      const [lockedPayment] = (await staffRows())[0].payments;
      const snapshot = await call("admin", "read", payroll);
      const linkKey = {
        ...payroll,
        expense: lockedPayment.expense,
        revision: snapshot.revision,
      };
      const association = {
        staff: person.id,
        period: payroll.month,
        method: "Cash",
      };
      const unlink = { ...linkKey, previous: association, next: null };
      const link = {
        ...linkKey,
        previous: null,
        next: { ...association, version: 2 },
      };
      await call("visitor", "staffLinks", payroll, 403);
      await call("visitor", "staffLink", unlink, 403);
      await call("other", "staffLink", unlink, 403);
      await call("admin", "staffLink", unlink);
      assert.equal((await january()).resolved, false);
      assert.deepEqual(await call("admin", "staffLinks", payroll), []);
      assert.equal((await call("guest", "staffDue", payroll)).pending, 40001);
      await call("guest", "staffLink", { ...link, revision: 0 }, 409);
      await call("guest", "staffLink", link);
      assert.equal((await january()).resolved, true);
      await db.query(
        `UPDATE "NestAlert" SET "resolvedAt"=now()-interval '3 months' WHERE reference=$1 AND period=$2`,
        [person.id, payroll.month],
      );
      assert.equal(await january(), undefined);
      assert.equal(await january(), undefined);
      await call("guest", "staffLink", link, 409);
      await call("admin", "staffLink", {
        ...link,
        previous: association,
        next: { ...link.next, method: "UPI" },
      });
      assert.equal(
        (await call("guest", "staffLinks", payroll))[0].method,
        "UPI",
      );
      assert.equal((await call("guest", "staffDue", payroll)).pending, 0);
      assert.deepEqual(await call("admin", "read", payroll), snapshot);
      for (const [kind, id] of [
        ["COOK", "cook"],
        ["MAID", "homehelp"],
        ["STAFF_SALARY", "staff-salary"],
      ]) {
        await call(
          "admin",
          "expense",
          {
            ...bill,
            kind,
            merchant: { id },
            date: "2026-02-01",
            month: "2026-02-01",
          },
          400,
        );
      }
      await call(
        "guest",
        "removeExpense",
        { ...payroll, revision: 5, expense: lockedPayment.expense },
        409,
      );
      await call(
        "admin",
        "staffArchive",
        { ...edit, version: 2, end: "2026-01-31", final: 40000 },
        409,
      );
      await call("admin", "staffArchive", {
        ...edit,
        version: 2,
        end: "2026-01-31",
      });
      assert.deepEqual(
        await call("admin", "staffDue", { stay, month: "2026-02-01" }),
        { count: 0, pending: 0 },
      );
      for (const [role, kind] of [
        ["Cooking", "COOK"],
        ["Cleaning", "MAID"],
      ]) {
        const month = role === "Cooking" ? "2026-02-01" : "2026-03-01";
        await call("admin", "staffAdd", {
          ...hire,
          start: month,
          profile: { ...profile, name: role, roles: [role] },
        });
        const staff = (await staffRows()).find(
          (r: { profile: { name: string } }) => r.profile.name === role,
        ).id;
        await call("admin", "staffPay", {
          ...payment,
          staff,
          month,
          version: 1,
          date: month,
        });
        const [item] = (await call("admin", "read", { stay, month })).expenses;
        assert.equal(item.kind, kind);
        const previous = { staff, period: month, method: "Cash" };
        const changeLink = {
          stay,
          month,
          revision: 1,
          expense: item.id,
          previous,
          next: null,
        };
        await call("guest", "staffLink", changeLink, 403);
        await call(
          "admin",
          "staffLink",
          {
            ...changeLink,
            next: {
              ...previous,
              period: payroll.month,
              staff: person.id,
              version: 3,
            },
          },
          409,
        );
        assert.equal(
          (await call("guest", "staffLinks", { stay, month }))[0].staff,
          staff,
        );
        assert.equal(item.shares[visitorId], undefined);
      }
      assert.equal(
        (await staffRows()).find((r: { id: string }) => r.id === person.id)
          .payments.length,
        1,
      );
      assert.ok(
        !JSON.stringify(await call("admin", "history", { stay })).includes(
          profile.notes,
        ),
      );
    }
    const direct = { stay, showDirectBalances: true };
    const beforeView = await call("admin", "read", scope);
    assert.equal(beforeView.showDirectBalances, false);
    for (const actor of ["guest", "visitor", "other"])
      await call(actor, "setSettlementView", direct, 403);
    await call(
      "admin",
      "setSettlementView",
      { stay, showDirectBalances: "true" },
      400,
    );
    await call("admin", "setSettlementView", direct);
    assert.deepEqual(await call("admin", "read", scope), {
      ...beforeView,
      showDirectBalances: true,
      direct: true,
      revision: beforeView.revision,
    });
    for (const actor of ["guest", "visitor"])
      assert.equal(
        (await call(actor, "read", { stay, month: "2025-10-01" }))
          .showDirectBalances,
        true,
      );
    const budget = {
      ...scope,
      scope: "Nest",
      limitPaise: 150000,
      recurring: false,
    };
    await call("guest", "setBudget", budget, 403);
    await call("visitor", "setBudget", budget, 403);
    await call("other", "getBudgets", scope, 403);
    await call("admin", "setBudget", { ...budget, limitPaise: 0 }, 400);
    await call("admin", "setBudget", { ...budget, ...past }, 409);
    await call("admin", "setBudget", budget);
    await call("guest", "setBudget", {
      ...budget,
      scope: "Personal",
      limitPaise: 80911,
    });
    assert.equal(
      (await call("admin", "getBudgets", scope)).Personal.limitPaise,
      null,
    );
    const privateBudget = { ...budget, scope: "Personal", limitPaise: 33771 };
    await call(
      "visitor",
      "setBudget",
      { ...privateBudget, member: people[0] },
      400,
    );
    const mine = await call("visitor", "setBudget", privateBudget);
    assert.equal(mine.Personal.limitPaise, 33771);
    assert.ok(!("Nest" in mine));
    const peerBudget = await call("guest", "getBudgets", scope);
    assert.equal(peerBudget.Nest.limitPaise, 150000);
    assert.equal(peerBudget.Personal.limitPaise, 80911);
    const adminHistory = await call("admin", "history", { stay });
    assert.ok(adminHistory.some((e: any) => e.after?.limitPaise === 150000));
    assert.ok(
      !adminHistory.some(
        (e: any) => e.entity === "Budget" && e.after?.memberId,
      ),
    );
    const visitorHistory = await call("visitor", "history", { stay });
    assert.ok(visitorHistory.some((e: any) => e.after?.limitPaise === 33771));
    assert.ok(!visitorHistory.some((e: any) => e.after?.limitPaise === 150000));
    const nextBudget = { stay, month: "2098-02-01" };
    const recurring = { ...budget, month: "2098-01-01", recurring: true };
    await call("admin", "setBudget", recurring);
    assert.equal(
      (await call("admin", "getBudgets", nextBudget)).Nest.limitPaise,
      150000,
    );
    await call("admin", "setBudget", {
      ...budget,
      ...nextBudget,
      limitPaise: 32100,
    });
    assert.equal(
      (await call("admin", "getBudgets", nextBudget)).Nest.limitPaise,
      32100,
    );
    const march = { stay, month: "2098-03-01" };
    assert.equal(
      (await call("admin", "getBudgets", march)).Nest.limitPaise,
      150000,
    );
    await call("admin", "setBudget", {
      ...recurring,
      ...march,
      limitPaise: null,
    });
    assert.equal(
      (await call("admin", "getBudgets", { stay, month: "2098-04-01" })).Nest
        .limitPaise,
      null,
    );
    assert.equal(
      (await call("admin", "getBudgets", nextBudget)).Nest.limitPaise,
      32100,
    );

    await call("admin", "transferAdmin", { stay, member: visitorId }, 403);
    await call("guest", "transferAdmin", { stay, member: people[0] }, 403);
    await call("admin", "transferAdmin", { stay, member: people[1] });
    const simplified = { stay, showDirectBalances: false };
    await call("admin", "setSettlementView", simplified, 403);
    await call("guest", "setSettlementView", simplified);
    assert.equal(
      (await call("admin", "read", scope)).showDirectBalances,
      false,
    );
    await call("admin", "deleteContact", target, 403);
    await call("guest", "deleteContact", target);
    await call("admin", "add", add, 403);
    await call("admin", "setBudget", budget, 403);
    await call("guest", "setBudget", budget);
    const roles = (await call("guest", "read", scope)).members;
    assert.equal(
      roles.filter((m: { role: string }) => m.role === "ADMIN").length,
      1,
    );
    assert.equal(roles[0].id, people[1]);
    await call("guest", "transferAdmin", { stay, member: people[0] });
    await call("admin", "save", {
      ...scope,
      revision: 0,
      days: "A".repeat(30),
    });
    const rent = { ...bill, ...scope, date: scope.month, revision: 1 };
    await call("admin", "expense", { ...rent, participants: [people[0]] }, 409);
    await call("admin", "expense", rent);
    const meal = {
      ...rent,
      revision: 2,
      kind: "FOOD",
      merchant: { id: "swiggy" },
      title: "Dinner",
      amount: 2000,
      participants: [people[0], visitorId],
    };
    await call(
      "visitor",
      "expense",
      { ...meal, date: "2025-10-01", month: "2025-10-01", revision: 0 },
      403,
    );
    const ownMonth = { stay, month: "2025-12-01" };
    await call("visitor", "expense", {
      ...meal,
      ...ownMonth,
      date: ownMonth.month,
      revision: 0,
      participants: [people[0]],
    });
    const paidByGuest = await call("visitor", "read", ownMonth);
    assert.equal(paidByGuest.expenses[0].payer, visitorId);
    assert.equal(paidByGuest.splitParticipants.length, 3);
    for (const m of paidByGuest.splitParticipants)
      assert.deepEqual(Object.keys(m).sort(), [
        "end",
        "id",
        "name",
        "role",
        "start",
      ]);
    const edit = {
      ...meal,
      ...ownMonth,
      date: ownMonth.month,
      revision: 1,
      editId: paidByGuest.expenses[0].id,
      title: "Edited",
    };
    await call("admin", "expense", edit, 403);
    await call("visitor", "expense", edit);
    await call("visitor", "removeExpense", {
      ...ownMonth,
      revision: 2,
      expense: edit.editId,
    });
    assert.equal((await call("visitor", "read", ownMonth)).expenses.length, 0);
    const changes = await call("visitor", "history", { stay });
    assert.ok(
      changes.some(
        (r: any) =>
          r.operation === "editExpense" && r.after?.title === "Edited",
      ),
    );
    assert.ok(!JSON.stringify(changes).includes("Rent"));
    await call("admin", "expense", meal);
    const open = await call("visitor", "read", scope);
    assert.deepEqual(
      open.expenses.map((e: { title: string }) => e.title),
      ["Dinner"],
    );
    assert.equal(open.members.length, 1);
    assert.equal(open.personalEstimate.length, 1);
    assert.equal(open.personalEstimate[0].amount, 1000);
    const resident = await call("guest", "read", scope);
    assert.equal(resident.expenses.length, 2);
    const [account] = await tx((q) =>
      q('SELECT id FROM "Account" WHERE subject=$1', ["visitor"]),
    );
    const grant = {
      account: account.id,
      id: stay,
      stays: [stay],
      scopes: ["ledger:read", "stays:read"],
    };
    const tool = (name: string, extra = {}) =>
      tx((q) =>
        execute(q, grant, name, { stayId: stay, month: scope.month, ...extra }),
      ) as Promise<any>;
    assert.equal((await tool("list_expenses")).expenses.length, 1);
    assert.equal((await tool("get_balances")).balances.length, 1);
    assert.equal((await tool("list_settlements")).transfers.length, 1);
    await assert.rejects(
      tool("get_expense", {
        expenseId: resident.expenses.find(
          (e: { kind: string }) => e.kind === "RENT",
        ).id,
      }),
      /NOT_FOUND/,
    );
    await archive({ ...scope, revision: 3 });
    await call("guest", "settle", { ...scope, revision: 4 });
    const privateHistory = await call("visitor", "read", scope);
    assert.equal(privateHistory.transfers.length, 1);
    assert.equal(privateHistory.transfers[0].from, visitorId);
    assert.equal(privateHistory.transfers[0].receipts.length, 0);
    assert.equal((await call("admin", "read", scope)).transfers.length, 2);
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
    // Opposite pending amounts in separate months must never cancel.
    const nest2 = (
      await call("admin", "create", {
        name: "Archive",
        person: "A",
        locality: "Test",
        date: "2024-01-01",
      })
    ).id;
    const firstMonth = { stay: nest2, month: "2024-01-01" };
    const secondMonth = { stay: nest2, month: "2024-02-01" };
    const ticket = await call("admin", "add", {
      ...add,
      stay: nest2,
      date: firstMonth.month,
    });
    await call("other", "join", ticket);
    const [owner, leaver] = (await call("admin", "read", firstMonth)).members;
    const remove = { stay: nest2, member: leaver.id };
    await call("admin", "getContact", { stay: nest2, member: visitorId }, 403);
    await call("other", "saveContact", { ...remove, contact });
    await call("admin", "removeMember", { stay: nest2, member: owner.id }, 403);
    await call("other", "removeMember", { stay: nest2, member: owner.id }, 403);
    await call("admin", "expense", {
      ...meal,
      ...firstMonth,
      date: firstMonth.month,
      revision: 0,
      participants: [leaver.id],
    });
    await call("admin", "removeMember", remove, 422);
    await call("other", "expense", {
      ...meal,
      ...secondMonth,
      date: secondMonth.month,
      revision: 0,
      participants: [owner.id],
    });
    await call("admin", "removeMember", remove, 422);
    await archive({ ...firstMonth, revision: 1 });
    await archive({ ...secondMonth, revision: 1 });
    await call("admin", "removeMember", remove, 422);
    await call("other", "settle", { ...firstMonth, revision: 2 });
    await call("admin", "removeMember", remove, 422);
    await call("admin", "settle", { ...secondMonth, revision: 2 });
    assert.deepEqual(await call("admin", "getContact", remove), contact);
    await call("admin", "removeMember", remove);
    await call("admin", "getContact", remove, 403);
    assert.equal(
      (
        await tx((q) =>
          q('SELECT 1 FROM "EmergencyContact" WHERE "memberId"=$1', [
            leaver.id,
          ]),
        )
      ).length,
      0,
    );
    await call("other", "read", firstMonth, 403);
    assert.equal((await call("other", "list")).length, 0);
    const archived = await call("admin", "read", firstMonth);
    assert.equal(archived.members.length, 1);
    assert.equal(archived.relatedNames[leaver.id], "Dev");
    assert.equal(archived.transfers[0].paid, true);
    assert.equal(archived.expenses[0].shares[leaver.id], meal.amount);
    await call("admin", "invite", remove, 403);
    const pendingLink = await call("admin", "add", {
      ...add,
      stay: nest2,
      role: "GUEST",
    });
    const pendingPerson = (await call("admin", "read", firstMonth)).members[1];
    await call("admin", "removeMember", {
      stay: nest2,
      member: pendingPerson.id,
    });
    await call("other", "join", pendingLink, 403);
    await call("admin", "expense", {
      ...bill,
      stay: nest2,
      participants: [owner.id],
      revision: 0,
    });
    const history = await call("admin", "history", { stay: nest2 });
    assert.ok(history.some((entry: any) => entry.operation === "removeMember"));
    const returnLink = await call("admin", "add", {
      ...add,
      stay: nest2,
      role: "GUEST",
      date: firstMonth.month,
    });
    await call("other", "join", returnLink);
    const may = { stay: nest2, month: "2025-05-01" };
    const current = (await call("admin", "read", may)).members[1];
    await call("admin", "expense", {
      ...meal,
      ...may,
      date: may.month,
      revision: 0,
      participants: [current.id],
    });
    await archive({ ...may, revision: 1 });
    await call(
      "other",
      "recordPayment",
      {
        ...may,
        to: owner.id,
        revision: 2,
        amount: meal.amount + 1,
        expenses: [],
      },
      400,
    );
    await call(
      "admin",
      "removeMember",
      { stay: nest2, member: current.id },
      422,
    );
    {
      const month = "2025-01-01";
      const { id: stay } = await call("admin", "create", {
        name: "Bills",
        locality: "Test",
        person: "Me",
        date: month,
      });
      for (const [actor, role] of [
        ["guest", "MEMBER"],
        ["visitor", "GUEST"],
      ]) {
        const link = await call("admin", "add", {
          stay,
          person: actor,
          role,
          date: month,
        });
        await call(actor, "join", link);
      }
      const profile = {
        name: "Electricity",
        account: "0012",
        notes: "",
        kind: "ELECTRICITY",
        merchant: "bescom",
        first: "2025-01-31",
        amount: null,
        interval: 1,
      };
      await call("visitor", "billList", { stay }, 403);
      await call("guest", "billAdd", { stay, profile }, 403);
      for (const account of ["", "   "])
        await call(
          "admin",
          "billAdd",
          { stay, profile: { ...profile, account } },
          400,
        );
      for (const merchant of ["mescom", "hescom", "gescom", "cesc-mysuru"])
        assert.ok(
          lookup.merchants.some(
            (m: any) => m.id === merchant && m.suggestedKind === "ELECTRICITY",
          ),
        );
      await call("admin", "billAdd", { stay, profile });
      const list = () => call("guest", "billList", { stay });
      const { rows } = await list();
      assert.deepEqual(
        rows.slice(0, 3).map((o: any) => o.due),
        ["2025-01-31", "2025-02-28", "2025-03-31"],
      );
      // Same utility and account cannot be scheduled again under another label.
      await call(
        "admin",
        "billAdd",
        {
          stay,
          profile: { ...profile, account: "00 12", name: "Second meter" },
        },
        422,
      );
      assert.equal((await list()).schedules.length, 1);
      const asOf = (today: string) => checkedAlerts(stay, today);
      assert.equal((await asOf("2025-01-27")).length, 0);
      assert.equal((await asOf("2025-01-28")).length, 1);
      assert.equal(rows[0].profile.account, "0012");
      await call(
        "admin",
        "billEdit",
        {
          stay,
          bill: rows[0].bill,
          version: 1,
          profile: {
            ...profile,
            merchant: "electricity",
            account: "   ",
            first: "2099-01-01",
          },
        },
        400,
      );
      const target = { stay, bill: rows[0].bill, period: month };
      await call("guest", "billInvoice", {
        ...target,
        version: 1,
        number: "INV01",
        issued: null,
        due: profile.first,
        amount: 50001,
      });
      const read = () => call("admin", "read", { stay, month });
      await call("admin", "save", {
        stay,
        month,
        revision: 0,
        days: "A".repeat(31),
      });
      const ids = (await read()).members.map((m: any) => m.id);
      const pay = {
        ...target,
        month,
        version: 2,
        amount: 50001,
        date: profile.first,
        revision: 1,
        participants: ids.slice(0, 2),
      };
      await call("guest", "billPay", { ...pay, participants: ids }, 409);
      await call("guest", "billPay", { ...pay, amount: 1 }, 409);
      await call("guest", "billPay", {
        ...pay,
        split: { mode: "shares", values: { [ids[0]]: 2 } },
      });
      await call("admin", "billPay", pay, 409);
      const [e] = (await read()).expenses;
      assert.equal(e.payer, ids[1]);
      assert.deepEqual(Object.values(e.shares).sort(), [16667, 33334]);
      assert.equal(
        (await call("guest", "listAlerts", { stay })).find(
          (a: any) => a.period === month,
        ).resolved,
        true,
      );
      const link = { ...target, month, expense: e.id };
      await call("admin", "billUnlink", { ...link, version: 3 });
      await call("guest", "billLink", { ...link, revision: 2, version: 4 });
      assert.equal((await read()).expenses.length, 1);
      await call("guest", "removeExpense", {
        stay,
        month,
        expense: e.id,
        revision: 2,
      });
      assert.equal((await list()).rows[0].payment, null);
      assert.equal(
        (await call("guest", "listAlerts", { stay })).find(
          (a: any) => a.period === month,
        ).resolved,
        false,
      );
      await call("admin", "billEdit", {
        stay,
        bill: target.bill,
        version: 1,
        profile: { ...profile, first: "2099-01-31", amount: 50000 },
      });
      assert.equal((await list()).rows[0].amount, 50001);
      await call("admin", "billArchive", {
        stay,
        bill: target.bill,
        version: 2,
      });
      assert.equal((await list()).schedules.length, 0);
      for (const [kind, merchant, interval] of [
        ["PIPED_GAS", "piped-gas", 2],
        ["WATER", "water", 3],
        ["RENT", "rent", 6],
        ["CUSTOM_BILL", "custom-bill", 12],
        ["WIFI", "wifi", 1],
        ["SOCIETY_MAINTENANCE", "society-maintenance", 3],
      ] as const) {
        await call("admin", "billAdd", {
          stay,
          profile: { ...profile, kind, merchant, interval, amount: 7200 },
        });
        const bills = (await list()).rows.filter(
          (o: any) => o.profile.kind === kind,
        );
        assert.equal(
          bills[1].period,
          new Date(Date.UTC(2025, interval, 1)).toISOString().slice(0, 10),
        );
        await call("guest", "billPay", {
          ...pay,
          bill: bills[0].bill,
          amount: 7200,
          version: 1,
          revision: (await read()).revision,
        });
      }
      const final = await read();
      assert.equal(final.expenses.length, 6);
      await archive({
        stay,
        month,
        revision: final.revision,
      });
      await call(
        "guest",
        "billPay",
        {
          ...pay,
          revision: final.revision + 1,
          version: 5,
          scheduleVersion: 3,
        },
        409,
      );
      const paid = (await list()).rows.find((o: any) => o.payment);
      const existing = {
        stay,
        month,
        expense: paid.payment.expense,
        bill: paid.bill,
        period: paid.period,
      };
      await call("admin", "billUnlink", { ...existing, version: paid.version });
      await call("admin", "billLink", {
        ...existing,
        version: paid.version + 1,
        revision: (await read()).revision,
      });
      assert.deepEqual((await read()).expenses, final.expenses);
      const first = "2097-02-01",
        paymentMonth = "2025-02-01";
      const schedule = { ...profile, first, account: "ABC-001", amount: 50001 };
      const addPower = async (account: string) => {
        await call("admin", "billAdd", {
          stay,
          profile: { ...schedule, account },
        });
        return (await list()).rows.find(
          (o: any) => o.profile.account === account,
        );
      };
      const original = await addPower(schedule.account);
      // Leading zeros matter. This distinct account must be allowed.
      await addPower("ABC-01");
      await call(
        "admin",
        "billAdd",
        { stay, profile: { ...schedule, account: " abc-001 " } },
        422,
      );
      const otherStay = await call("admin", "create", {
        name: "Another",
        locality: "Test",
        date: month,
        person: "Admin",
      });
      await call("admin", "billAdd", { stay: otherStay.id, profile: schedule });
      const second = await addPower("ABC-002");
      const editPower = { stay, bill: original.bill, version: 1 };
      await call(
        "admin",
        "billEdit",
        { ...editPower, profile: { ...schedule, account: "abc-002" } },
        422,
      );
      const request = {
        ...pay,
        bill: original.bill,
        period: first,
        version: original.version,
        scheduleVersion: original.scheduleVersion,
        month: paymentMonth,
        date: paymentMonth,
        revision: 0,
      };
      await call("admin", "billEdit", {
        ...editPower,
        profile: { ...schedule, merchant: "mescom", account: "NEW-001" },
      });
      const replacement = (await list()).rows.find(
        (o: any) => o.bill === original.bill,
      );
      assert.equal(replacement.version, original.version);
      assert.equal(replacement.scheduleVersion, 2);
      await call("guest", "billPay", request, 409);
      await call(
        "guest",
        "billPay",
        { ...request, scheduleVersion: undefined },
        409,
      );
      const payments = () =>
        call("admin", "read", { stay, month: paymentMonth });
      assert.equal((await payments()).expenses.length, 0);
      await call("guest", "billPay", {
        ...request,
        scheduleVersion: replacement.scheduleVersion,
      });
      const [expense] = (await payments()).expenses;
      assert.equal(expense.merchant.id, "mescom");
      // Simulate a legacy duplicate without changing any real records.
      await tx((q) =>
        q(
          'UPDATE "BillOccurrence" SET profile=$3 WHERE "stayId"=$1 AND bill=$2',
          [stay, second.bill, replacement.profile],
        ),
      );
      assert.ok(
        !(await list()).rows.some(
          (o: any) => o.bill === second.bill && o.period === first,
        ),
      );
      await call(
        "guest",
        "billPay",
        { ...request, bill: second.bill, revision: 1 },
        422,
      );
      assert.equal((await payments()).expenses.length, 1);
      const reminders = () => checkedAlerts(stay, first);
      const duplicateAlert = (a: {
        kind: string;
        bill?: string;
        period: string;
      }) => a.kind === "bill" && a.bill === second.bill && a.period === first;
      assert.ok(!(await reminders()).some(duplicateAlert));
      await call("admin", "billUnlink", {
        stay,
        bill: original.bill,
        period: first,
        version: 2,
        scheduleVersion: 2,
        month: paymentMonth,
        expense: expense.id,
      });
      assert.ok(
        (await list()).rows.some(
          (o: any) => o.bill === second.bill && o.period === first,
        ),
      );
      assert.ok((await reminders()).some(duplicateAlert));
    }
    {
      await db.exec(`UPDATE "Session" SET expires='2027-03-01T00:00:00Z'`);
      context.mock.timers.enable({
        apis: ["Date"],
        now: Date.parse("2026-12-12T08:00:00Z"),
      });
      const month = "2026-12-01";
      const { id: stay } = await call("admin", "create", {
        person: "Admin",
        date: month,
        locality: "QA",
        name: "Rolling",
      });
      const base = { stay, month },
        read = () => call("admin", "read", base);
      for (const actor of ["guest", "visitor"])
        await call(
          actor,
          "join",
          await call("admin", "add", {
            stay,
            date: month,
            person: actor,
            role: actor === "guest" ? "MEMBER" : "GUEST",
          }),
        );

      const members = (await read()).members;
      const [x, y, z] = ["Admin", "guest", "visitor"].map(
        (name) => members.find((m: any) => m.name === name).id,
      );
      const expense = {
        ...base,
        date: month,
        kind: "FOOD",
        merchant: { id: "swiggy" },
        title: "Lunch",
        amount: 50000,
        participants: [y],
      };
      await call("admin", "expense", { ...expense, revision: 0 });
      await call("visitor", "expense", {
        ...expense,
        participants: [x],
        revision: 1,
      });
      assert.equal((await read()).transfers[0].to, z);
      const pay = { ...base, to: x, revision: 3, expenses: [], amount: 50000 };
      await call("guest", "setSettlementDay", { stay, day: 1 }, 403);
      await call("admin", "setSettlementDay", { stay, day: 32 }, 400);
      await call("admin", "setSettlementView", {
        stay,
        showDirectBalances: true,
      });
      assert.equal((await read()).transfers.length, 2);
      assert.equal((await read()).settlementOpen, false);
      assert.deepEqual((await read()).outstandingMonths, []);
      await call("guest", "recordPayment", pay, 409);
      await call("guest", "openSettlements", { ...base, revision: 3 }, 403);
      await call("admin", "openSettlements", { ...base, revision: 3 });
      await call("admin", "openSettlements", { ...base, revision: 4 }, 409);
      await call("admin", "setSettlementDay", { stay, day: 31 });
      assert.equal((await read()).opensOn, "2026-12-12");
      assert.deepEqual((await read()).outstandingMonths, [month]);
      await call(
        "guest",
        "recordPayment",
        { ...pay, revision: 4, amount: 50001 },
        400,
      );
      await call("guest", "recordPayment", { ...pay, revision: 4 });
      await call("guest", "recordPayment", { ...pay, revision: 4 }, 409);
      await call("admin", "setSettlementView", {
        stay,
        showDirectBalances: false,
      });
      const paid = await read();
      assert.ok(paid.direct && paid.methodFixed && !paid.locked);
      assert.equal((await call("visitor", "read", base)).transfers.length, 1);
      const editId = paid.expenses.find((e: any) => e.payer === x).id;
      await call("admin", "expense", {
        ...expense,
        editId,
        amount: 40000,
        revision: 5,
      });
      const corrected = await read();
      assert.equal(
        corrected.transfers.find((t: any) => t.to === y).amount,
        10000,
      );
      assert.equal(
        corrected.transfers.find((t: any) => t.to === x).receipts[0].amount,
        50000,
      );
      await call("admin", "expense", {
        ...expense,
        amount: 15000,
        revision: 6,
      });
      const late = (await call("guest", "read", base)).transfers.find(
        (t: any) => t.to === x,
      );
      assert.equal(late.amount - late.receipts[0].amount, 5000);
      await call("guest", "undoPayment", {
        ...base,
        revision: 7,
        payment: late.receipts[0].reversibleId,
      });
      assert.equal(
        (await read()).transfers.find((t: any) => t.to === x).amount,
        55000,
      );
      assert.equal((await read()).direct, true);
      const next = { stay, month: "2027-01-01" };
      assert.equal((await call("admin", "read", next)).direct, false);
      await call("admin", "setSettlementDay", { stay, day: 5 });
      context.mock.timers.setTime(Date.parse("2027-01-04T18:29:59Z"));
      assert.equal((await call("admin", "read", next)).settlementOpen, false);
      context.mock.timers.setTime(Date.parse("2027-01-04T18:30:00Z"));
      assert.equal((await call("admin", "read", next)).settlementOpen, true);
      await call("admin", "setSettlementDay", { stay, day: null });
      assert.equal((await call("admin", "read", next)).settlementOpen, true);
      const jan = { ...expense, ...next, date: next.month };
      await call("admin", "expense", { ...jan, revision: 0 });
      await call("visitor", "expense", {
        ...jan,
        participants: [x],
        revision: 1,
      });
      const simplifiedPayment = {
        ...pay,
        ...next,
        revision: 2,
        to: z,
        amount: 10001,
      };
      await call("guest", "recordPayment", simplifiedPayment);
      const snapshot = () => call("admin", "read", next);
      const january = await snapshot();
      assert.equal(january.transfers[0].amount, 50000);
      assert.equal(january.transfers[0].receipts[0].amount, 10001);
      await call("admin", "removeExpense", {
        ...next,
        expense: january.expenses.find((e: any) => e.payer === x).id,
        revision: 3,
      });
      const changed = await snapshot();
      assert.equal(
        changed.transfers.find((t: any) => t.from === x && t.to === y).amount,
        10001,
      );
      assert.equal(
        changed.transfers.find((t: any) => t.from === x && t.to === z).amount,
        39999,
      );
      assert.ok(
        changed.transfers.find((t: any) => t.from === y && t.to === z).paid,
      );
      // A net-zero intermediary can leave without creating two unpayable Direct transfers later.
      context.mock.timers.setTime(Date.parse("2027-02-08T08:00:00Z"));
      const feb = { stay, month: "2027-02-01" };
      await call(
        "other",
        "join",
        await call("admin", "add", {
          stay,
          date: feb.month,
          person: "Intermediary",
          role: "MEMBER",
        }),
      );
      const intermediary = (await call("admin", "read", feb)).members.find(
        (m: any) => m.name === "Intermediary",
      ).id;
      const food = { ...expense, ...feb, date: feb.month };
      await call("other", "expense", { ...food, revision: 0 });
      await call("admin", "expense", {
        ...food,
        participants: [intermediary],
        revision: 1,
      });
      await call("admin", "removeMember", { stay, member: intermediary });
      await call("admin", "setSettlementView", {
        stay,
        showDirectBalances: true,
      });
      const afterRemoval = await call("admin", "read", feb);
      assert.equal(afterRemoval.direct, false);
      assert.equal(afterRemoval.transfers.length, 1);
      assert.equal(afterRemoval.transfers[0].to, x);
      assert.equal(afterRemoval.transfers[0].from, y);
      const legacyBefore = await call("admin", "read", past);
      await db.exec(
        readFileSync(
          "prisma/migrations/024_rolling_settlements/migration.sql",
          "utf8",
        ),
      );
      assert.deepEqual((await snapshot()).transfers, changed.transfers);
      assert.deepEqual(
        (await call("admin", "read", past)).transfers,
        legacyBefore.transfers,
      );
      context.mock.timers.reset();
    }
    // Verify migration 025 idempotency, RLS, view security_invoker, trigger search_path, and photo bounds.
    await db.exec(
      readFileSync(
        "prisma/migrations/025_perf_security_hardening/migration.sql",
        "utf8",
      ),
    );
    const rlsOff = await db.query(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='hissanest' AND c.relkind='r' AND NOT c.relrowsecurity`,
    );
    assert.deepEqual(rlsOff.rows, []);
    const invoker = await db.query<{ reloptions: string[] | null }>(
      `SELECT c.reloptions FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='hissanest' AND c.relname='SettlementBalance'`,
    );
    assert.ok(invoker.rows[0]?.reloptions?.includes("security_invoker=true"));
    const fnPaths = await db.query<{
      proname: string;
      proconfig: string[] | null;
    }>(
      `SELECT p.proname, p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname='hissanest' AND p.proname IN ('audit_write','audit_contact','audit_staff')`,
    );
    assert.equal(fnPaths.rows.length, 3);
    for (const row of fnPaths.rows)
      assert.ok(row.proconfig?.includes("search_path=hissanest, pg_temp"));
    await assert.rejects(() =>
      db.query(
        `INSERT INTO "NestStaff" ("stayId",profile,photo,start_date) VALUES ($1,'{}'::jsonb,repeat('x',24577)::bytea,'2026-01-01')`,
        [stay],
      ),
    );
    // Reject truncated/fake JPEG header missing byte 2 (0xFF).
    await call(
      "admin",
      "setProfilePhoto",
      { photo: Buffer.from([255, 216, 0, 0]).toString("base64") },
      400,
    );
    await call("guest", "logout");
    await call("guest", "list", {}, 401);
  } finally {
    await db.close();
  }
});
