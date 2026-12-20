import { verifyClient } from "../../mcp/tests/sdk.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { issuer } from "../../src/server/issuer.ts";
import { gateway } from "../../mcp/gateway.ts";
import type { Transaction } from "../../src/server/db.ts";
test("MCP dev consent, PKCE, scoped read and disconnect", async () => {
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
    const app = issuer(tx, origin, hash(secret));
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
    const connections = await (
      await post("/oauth/consent", { action: "connections" })
    ).json();
    for (const { id } of connections)
      await post("/oauth/consent", { action: "disconnect", id });
    assert.equal((await rpc(token, "tools/list")).status, 401);
  } finally {
    await db.close();
  }
});
