import { verifyClient } from "../../mcp/tests/sdk.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { issuer } from "../../src/server/issuer.ts";
import { gateway } from "../../mcp/gateway.ts";
import type { Transaction } from "../../src/server/db.ts";
test("MCP dev consent, PKCE, scoped reads, reviewed changes and disconnect", async () => {
  const db = new PGlite();
  try {
    for (const name of [
      "001_hissanest",
      "002_mcp",
      "003_merchants",
      "004_expense_kinds",
      "005_service_catalogue",
      "006_other_merchant",
      "007_settlements",
      "008_profile_photos",
      "009_entertainment_kinds",
      "010_entertainment_merchants",
      "011_mcp_changes",
    ])
      await db.transaction((t) =>
        t.exec(
          readFileSync("prisma/migrations/" + name + "/migration.sql", "utf8"),
        ),
      );
    await db.exec("SET search_path TO hissanest");
    const tx: Transaction = (work) =>
      db.transaction((t) =>
        work(async (s, v) => (await t.query<Record<string, any>>(s, v)).rows),
      );
    const origin = "https://hissanest-dev.vercel.app",
      resource = "https://hissanest-mcp-dev.vercel.app/mcp",
      secret = "s".repeat(48);
    const hash = (s: string) => createHash("sha256").update(s).digest("hex");
    const app = issuer(tx, origin, hash(secret), true);
    const mcp = gateway(resource, origin, secret, async (req: Request) =>
      app(req),
    );
    const post = (path: string, body: unknown) =>
      app(
        new Request(origin + path, {
          method: "POST",
          headers: {
            origin,
            cookie: "__Host-sid=test",
            "content-type": "application/json",
            "x-hissanest": "1",
          },
          body: JSON.stringify(body),
        }),
      );
    const rpc = (token: string, method: string, params = {}) =>
      mcp(
        new Request(resource, {
          method: "POST",
          headers: {
            authorization: "Bearer " + token,
            accept: "application/json, text/event-stream",
            "content-type": "application/json",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        }),
      );
    assert.equal((await rpc("bad", "tools/list")).status, 401);
    const [user] = await tx((q) =>
      q(`INSERT INTO "Account"(subject) VALUES('google:dev') RETURNING id`),
    );
    await tx((q) =>
      q(`INSERT INTO "Session" VALUES($1,$2,now()+interval '1 hour')`, [
        hash(origin + "|test"),
        user.id,
      ]),
    );
    const { nestAction } = await import("../../src/server/service.ts");
    const create = (name: string) =>
      tx((q) =>
        nestAction(q, user.id, {
          action: "create",
          name,
          locality: "Test",
          person: "Sam",
          date: "2024-01-01",
        }),
      ) as Promise<{ id: string }>;
    const { id: stayId } = await create("Selected"),
      other = await create("Other");
    const verifier = "x".repeat(64);
    const params = {
      client_id: "hissanest-inspector-dev",
      redirect_uri: "http://localhost:6274/oauth/callback",
      response_type: "code",
      resource,
      state: "test",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    };
    async function grant(scope?: string) {
      const query = new URLSearchParams({
        ...params,
        ...(scope ? { scope } : {}),
      }).toString();
      const consent = await post("/oauth/consent", {
        action: "allow",
        query,
        stays: [stayId],
      });
      assert.equal(consent.status, 200);
      const code = new URL((await consent.json()).url).searchParams.get(
        "code",
      )!;
      return (code_verifier = verifier) =>
        app(
          new Request(origin + "/oauth/token", {
            method: "POST",
            body: new URLSearchParams({
              code,
              code_verifier,
              client_id: params.client_id,
              redirect_uri: params.redirect_uri,
              resource,
              grant_type: "authorization_code",
            }),
          }),
        );
    }
    assert.equal((await (await grant())("y".repeat(64))).status, 400);
    const redeem = await grant();
    const response = await redeem();
    assert.equal(response.status, 200);
    const token = (await response.json()).access_token;
    await verifyClient(resource, token, mcp);
    assert.equal((await redeem()).status, 400);
    const list = await rpc(token, "tools/list");
    assert.equal(list.status, 200);
    assert.equal((await list.json()).result.tools.length, 10);
    async function call(name: string, args: object = {}, access = token) {
      const r = await rpc(access, "tools/call", { name, arguments: args });
      assert.equal(r.status, 200);
      const body = await r.json();
      assert.ok(body.result?.structuredContent, JSON.stringify(body));
      return body.result.structuredContent;
    }
    const data = await call("list_stays");
    assert.deepEqual(
      data.stays.map((s: { name: string }) => s.name),
      ["Selected"],
    );
    const member = data.stays[0].myMemberId;
    const month = { stayId, month: "2024-02-01" };
    assert.equal((await call("get_my_availability", month)).days.length, 29);
    assert.equal(
      (await call("get_month_summary", { ...month, stayId: other.id })).code,
      "NOT_FOUND",
    );
    assert.equal(
      (await call("get_month_summary", { ...month, account: user.id })).code,
      "INVALID_INPUT",
    );
    assert.equal((await call("request_add_expense", month)).code, "FORBIDDEN");
    const readOnly = (await (await (await grant("stays:read"))()).json())
      .access_token;
    assert.equal(
      (await call("get_balances", month, readOnly)).code,
      "FORBIDDEN",
    );
    const bill = {
      ...month,
      title: "Food",
      date: "2024-02-03",
      kind: "FOOD",
      amountPaise: 3001,
      participantIds: [member],
    };
    assert.deepEqual((await call("preview_expense_split", bill)).shares, {
      [member]: 3001,
    });
    assert.equal((await call("get_month_summary", month)).expenseCount, 0);
    await tx((q) =>
      nestAction(q, user.id, {
        action: "expense",
        merchant: { id: "blinkit" },
        stay: stayId,
        month: month.month,
        title: "Food",
        date: bill.date,
        amount: 3001,
        participants: [member],
        revision: 0,
        kind: "QUICK_COMMERCE",
      }),
    );
    const [entry] = (await call("list_expenses", month)).expenses;
    assert.equal(entry.merchant.name, "Blinkit");
    assert.equal(
      (await call("list_expenses", { ...month, merchantId: "swiggy" })).expenses
        .length,
      0,
    );
    assert.equal(
      (await call("get_expense", { ...month, expenseId: entry.expenseId }))
        .expense.amountPaise,
      3001,
    );
    assert.equal((await call("list_housemates", month)).members[0].name, "Sam");
    assert.equal((await call("get_balances", month)).balances[0].netPaise, 0);
    assert.equal((await call("list_settlements", month)).phase, "ESTIMATED");
    assert.deepEqual((await call("get_availability_summary", month)).members, [
      { memberId: member, homeCount: 0, awayCount: 0, unknownCount: 29 },
    ]);
    const access = (
      await (
        await (
          await grant(
            "stays:read ledger:read availability:read expenses:write availability:write settlements:write",
          )
        )()
      ).json()
    ).access_token;
    const write = (name: string, args: object) => call(name, args, access);
    const decide = async (action: string, id: string) => {
      const res = await post("/oauth/consent", { action, id });
      assert.equal(res.status, 200);
      return res.json();
    };
    const tools = (await (await rpc(access, "tools/list")).json()).result.tools;
    assert.equal(
      tools.filter((t: any) => !t.annotations.readOnlyHint).length,
      4,
    );
    assert.ok(
      (await write("list_merchants", {})).merchants.some(
        (m: any) => m.id === "netflix",
      ),
    );
    const { kind, ...fields } = bill;
    const add = {
      ...fields,
      merchantId: "swiggy",
      revision: 1,
      idempotencyKey: randomUUID(),
    };
    const propose = (args: object) => write("request_add_expense", args);
    assert.equal(
      (await propose({ ...add, stayId: other.id })).code,
      "NOT_FOUND",
    );
    assert.equal(
      (await propose({ ...add, payerId: member })).code,
      "INVALID_INPUT",
    );
    const pending = await propose(add);
    assert.equal(pending.status, "PENDING", JSON.stringify(pending));
    assert.equal(
      (await decide("review", pending.changeId)).title,
      "Add expense",
    );
    assert.equal((await call("list_expenses", month)).expenses.length, 1);
    assert.deepEqual(await propose(add), pending);
    assert.equal(
      (await propose({ ...add, amountPaise: 1 })).code,
      "KEY_CONFLICT",
    );
    assert.equal(
      (await call("get_change_status", { changeId: pending.changeId })).code,
      "FORBIDDEN",
    );
    const applied = await decide("approve", pending.changeId);
    assert.equal(applied.status, "APPLIED");
    assert.deepEqual(await decide("approve", pending.changeId), applied);
    assert.deepEqual(await propose(add), applied);
    assert.deepEqual(
      await write("get_change_status", { changeId: pending.changeId }),
      applied,
    );
    const edit = {
      ...add,
      amountPaise: 999,
      revision: 2,
      expenseId: applied.receipt.expenseId,
      idempotencyKey: randomUUID(),
    };
    const update = await write("request_update_expense", edit);
    const stale = await propose({
      ...add,
      revision: 2,
      idempotencyKey: randomUUID(),
    });
    assert.equal((await decide("approve", update.changeId)).status, "APPLIED");
    assert.equal((await decide("approve", stale.changeId)).status, "STALE");
    const edited = (
      await call("get_expense", { ...month, expenseId: edit.expenseId })
    ).expense;
    assert.equal(edited.amountPaise, 999);
    assert.equal(edited.shares[member], 999);
    assert.equal((await call("list_expenses", month)).expenses.length, 2);
    const range = { start: "2024-02-03", end: "2024-02-05", status: "AWAY" };
    const calendar = (ranges: object[], revision = 3) =>
      write("request_availability_update", {
        ...month,
        ranges,
        revision,
        idempotencyKey: randomUUID(),
      });
    assert.equal((await calendar([range, range])).code, "INVALID_INPUT");
    assert.equal(
      (await decide("reject", (await calendar([range])).changeId)).status,
      "REJECTED",
    );
    await decide("approve", (await calendar([range])).changeId);
    await decide(
      "approve",
      (await calendar([{ ...range, end: range.start, status: "UNKNOWN" }], 4))
        .changeId,
    );
    const days = (await call("get_my_availability", month)).days;
    assert.deepEqual(
      days.slice(2, 6).map((d: any) => d.status),
      ["UNKNOWN", "AWAY", "AWAY", "UNKNOWN"],
    );
    const [guest] = await tx((q) =>
      q(`INSERT INTO "Account"(subject) VALUES('google:guest') RETURNING id`),
    );
    const invite = (await tx((q) =>
      nestAction(q, user.id, {
        action: "add",
        stay: stayId,
        person: "Guest",
        role: "OWNER",
        date: "2024-01-01",
      }),
    )) as { code: string };
    await tx((q) =>
      nestAction(q, guest.id, { action: "join", code: invite.code }),
    );
    const base = { stay: stayId, month: month.month };
    await tx((q) =>
      nestAction(q, guest.id, {
        ...base,
        action: "expense",
        title: "Lunch",
        date: bill.date,
        kind: "FOOD",
        merchant: { id: "swiggy" },
        participants: [member],
        amount: 70000,
        revision: 5,
      }),
    );
    const lunch = (await call("list_expenses", month)).expenses.find(
      (e: any) => e.title === "Lunch",
    );
    assert.equal(
      (
        await write("request_update_expense", {
          ...edit,
          expenseId: lunch.expenseId,
          revision: 6,
          idempotencyKey: randomUUID(),
        })
      ).code,
      "FORBIDDEN",
    );
    await tx((q) =>
      nestAction(q, user.id, { ...base, action: "finalize", revision: 6 }),
    );
    assert.equal((await calendar([range], 7)).code, "MONTH_LOCKED");
    const payment = {
      ...month,
      toMemberId: lunch.payerId,
      amountPaise: 60000,
      revision: 7,
      idempotencyKey: randomUUID(),
    };
    assert.equal(
      (
        await write("request_record_payment", {
          ...payment,
          expenseIds: [lunch.expenseId],
        })
      ).code,
      "INVALID_INPUT",
    );
    const pay = await write("request_record_payment", payment);
    assert.equal((await decide("approve", pay.changeId)).status, "APPLIED");
    assert.equal(
      (await write("request_record_payment", payment)).status,
      "APPLIED",
    );
    assert.equal(
      (await call("list_settlements", month)).transfers[0].pendingPaise,
      10000,
    );
    const expiring = await write("request_record_payment", {
      ...payment,
      amountPaise: 10000,
      revision: 8,
      idempotencyKey: randomUUID(),
    });
    await tx((q) =>
      q("UPDATE mcp_change SET expires=now()-interval '1 second' WHERE id=$1", [
        expiring.changeId,
      ]),
    );
    assert.equal(
      (await decide("approve", expiring.changeId)).status,
      "EXPIRED",
    );
    const revoked = await write("request_record_payment", {
      ...payment,
      amountPaise: 10000,
      revision: 8,
      idempotencyKey: randomUUID(),
    });
    const otherGrant = (
      await (await (await grant("ledger:read settlements:write"))()).json()
    ).access_token;
    assert.equal(
      (
        await call(
          "get_change_status",
          { changeId: revoked.changeId },
          otherGrant,
        )
      ).code,
      "NOT_FOUND",
    );
    const disabled = issuer(tx, origin, hash(secret), false);
    const metadata = await disabled(
      new Request(origin + "/.well-known/oauth-authorization-server"),
    );
    assert.equal((await metadata.json()).scopes_supported.length, 3);
    const connections = await (
      await post("/oauth/consent", { action: "connections" })
    ).json();
    for (const { id } of connections)
      await post("/oauth/consent", { action: "disconnect", id });
    assert.equal((await rpc(token, "tools/list")).status, 401);
    assert.equal(
      (
        await post("/oauth/consent", {
          action: "approve",
          id: revoked.changeId,
        })
      ).status,
      403,
    );
  } finally {
    await db.close();
  }
});
