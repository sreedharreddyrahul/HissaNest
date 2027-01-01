import { indiaToday } from "../../src/domain/ledger.ts";
import { verifyClient } from "../../mcp/tests/sdk.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { issuer } from "../../src/server/issuer.ts";
import { gateway } from "../../mcp/gateway.ts";
import type { Transaction } from "../../src/server/db.ts";
for (const production of [false, true])
  test(`MCP ${production ? "production" : "dev"} consent, PKCE, scoped reads, reviewed changes and disconnect`, () =>
    exerciseMcp(production));
async function exerciseMcp(production: boolean) {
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
      "012_nest_roles",
      "013_history",
      "014_connections",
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
    const origin = production
        ? "https://hissanest.vercel.app"
        : "https://hissanest-dev.vercel.app",
      resource = production
        ? "https://hissanest-mcp.vercel.app/mcp"
        : "https://hissanest-mcp-dev.vercel.app/mcp",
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
      client_id: production ? "hissanest-inspector" : "hissanest-inspector-dev",
      redirect_uri: "http://localhost:6274/oauth/callback",
      response_type: "code",
      resource,
      state: "test",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    };
    const wrongResource = production
      ? "https://hissanest-mcp-dev.vercel.app/mcp"
      : "https://hissanest-mcp.vercel.app/mcp";
    const wrongOrigin = production
      ? "https://hissanest-dev.vercel.app"
      : "https://hissanest.vercel.app";
    assert.equal(
      (
        await app(
          new Request(wrongOrigin + "/.well-known/oauth-authorization-server"),
        )
      ).status,
      503,
    );
    assert.equal(
      (
        await post("/oauth/consent", {
          action: "preview",
          query: new URLSearchParams({
            ...params,
            resource: wrongResource,
          }).toString(),
        })
      ).status,
      400,
    );
    async function grant(scope?: string, selected: string | string[] = stayId) {
      const query = new URLSearchParams({
        ...params,
        ...(scope ? { scope } : {}),
      }).toString();
      const consent = await post("/oauth/consent", {
        action: "allow",
        query,
        stays: Array.isArray(selected) ? selected : [selected],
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
    const otherGateway = gateway(wrongResource, origin, secret, (req) =>
      app(req),
    );
    const cross = await otherGateway(
      new Request(wrongResource, {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    assert.equal(cross.status, 401);
    await verifyClient(resource, token, mcp);
    assert.equal((await redeem()).status, 400);
    const list = await rpc(token, "tools/list");
    assert.equal(list.status, 200);
    assert.equal((await list.json()).result.tools.length, 11);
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
    const rpcResult = async (access: string, method: string, params = {}) => {
      const response = await rpc(access, method, params);
      assert.equal(response.status, 200);
      return response.json();
    };
    const readResource = async (access: string, uri: string) => {
      const body = await rpcResult(access, "resources/read", { uri });
      assert.ok(body.result, JSON.stringify(body.error));
      const [item] = body.result.contents;
      assert.equal(item.uri, uri);
      return JSON.parse(item.text);
    };
    const unavailable = async (access: string, uri: string) => {
      const body = await rpcResult(access, "resources/read", { uri });
      assert.equal(body.error?.code, -32602, uri);
    };
    const baseUri = "hissanest://nests/" + stayId + "/months/2024-02";
    const listed = await rpcResult(token, "resources/list");
    assert.ok(!JSON.stringify(listed).includes(other.id));
    assert.equal(
      (await rpcResult(token, "resources/list", { cursor: "bad" })).error.code,
      -32602,
    );
    for (const uri of [
      baseUri + "/budgets",
      baseUri.replace(stayId, other.id) + "/expenses",
      baseUri + "/expenses?extra=true",
      baseUri + "/../expenses",
      baseUri + "/request_remove_expense",
      "file:///etc/passwd",
      "https://example.org/",
      "hissanest://nests#foo",
      baseUri.replace("2024-02", "2024-13") + "/balances",
    ])
      await unavailable(token, uri);
    const member = data.stays[0].myMemberId;
    const month = { stayId, month: "2024-02-01" };
    const december = await call("list_expenses", { stayId, month: "2026-12" });
    assert.equal(december.month, "2026-12-01");
    assert.deepEqual(
      december,
      await call("list_expenses", { stayId, month: "2026-12-01" }),
    );
    for (const value of [
      undefined,
      null,
      "December 2026",
      "2026-13",
      "2026-12-02",
      "2026-12-01T00:00:00Z",
    ]) {
      const invalid = await call("list_expenses", { stayId, month: value });
      assert.equal(invalid.code, "INVALID_INPUT");
      assert.match(invalid.message, /YYYY-MM-01/);
    }
    assert.match(
      (await call("list_expenses", { ...month, limit: 0 })).message,
      /limit/,
    );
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
    await unavailable(readOnly, baseUri + "/expenses");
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
    assert.deepEqual(
      (await call("list_expenses", { stayId, month: "2024-02" })).expenses,
      [entry],
    );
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
    assert.equal((await call("list_settlements", month)).phase, "OPEN");
    assert.deepEqual((await call("get_availability_summary", month)).members, [
      { memberId: member, homeCount: 0, awayCount: 0, unknownCount: 29 },
    ]);
    const access = (
      await (
        await (
          await grant(
            "stays:read ledger:read availability:read expenses:write availability:write settlements:write expenses:delete settlements:undo members:write onboarding:write budgets:read budgets:write reports:read history:read members:remove bills:read bills:write staff:read staff:salary:read staff:salary:write staff:attendance:read staff:attendance:write alerts:read",
          )
        )()
      ).json()
    ).access_token;
    await verifyClient(resource, access, mcp, true);
    const write = (name: string, args: object) => call(name, args, access);
    const decide = async (action: string, id: string) => {
      const res = await post("/oauth/consent", { action, id });
      assert.equal(res.status, 200);
      return res.json();
    };
    const templates = (await rpcResult(access, "resources/templates/list"))
      .result.resourceTemplates;
    for (const template of templates) {
      const uri = template.uriTemplate
        .replace("{stayId}", stayId)
        .replace("{month}", "2024-02")
        .replace("{expenseId}", entry.expenseId)
        .replace("{scope}", "Personal");
      const resourceData = await readResource(access, uri);
      assert.equal(resourceData.stayId, stayId);
    }
    assert.deepEqual(
      (await readResource(token, baseUri + "/expenses")).expenses,
      [entry],
    );
    assert.deepEqual(
      (await readResource(token, baseUri + "/expenses/" + entry.expenseId))
        .expense,
      entry,
    );
    const tools = (await (await rpc(access, "tools/list")).json()).result.tools;
    assert.equal(tools.length, 54);
    for (const tool of tools) {
      const field = tool.inputSchema.properties.month;
      if (!field) continue;
      assert.match(tool.description, /YYYY-MM-01/);
      assert.match(field.description, /2026-12-01/);
      const pattern = new RegExp(field.pattern);
      assert.ok(
        pattern.test("2026-12") &&
          pattern.test("2026-12-01") &&
          !pattern.test("2026-12-31"),
      );
    }
    assert.deepEqual(
      tools
        .filter((t: any) => t.annotations.destructiveHint)
        .map((t: any) => t.name)
        .sort(),
      [
        "request_unlink_bill_expense",
        "request_update_staff_expense_link",
        "request_availability_update",
        "request_record_payment",
        "request_update_expense",
        "request_change_role",

        "request_invitation",
        "request_remove_expense",
        "request_transfer_admin",
        "request_remove_nestmate",
        "request_remove_budget",
        "request_set_personal_budget",
        "request_set_nest_budget",
        "request_undo_settlement",
      ].sort(),
    );
    assert.equal(
      tools.filter((t: any) => !t.annotations.readOnlyHint).length,
      23,
    );
    assert.ok(
      (await write("list_merchants", {})).merchants.some(
        (m: any) => m.id === "netflix",
      ),
    );
    assert.equal(new Set(tools.map((t: any) => t.name)).size, 54);
    assert.ok((await call("list_merchants")).merchants.length);
    assert.equal((await call("get_budgets", month)).code, "FORBIDDEN");
    assert.equal(
      (await call("get_change_history", { stayId })).code,
      "FORBIDDEN",
    );
    assert.equal(
      (await write("get_change_history", { stayId: other.id })).code,
      "NOT_FOUND",
    );
    const summary = await call("get_month_summary", month);
    assert.equal(summary.nestTotalPaise, 0);
    assert.equal(summary.mySharePaise, 3001);
    const personal = { ...month, scope: "Personal" };
    assert.equal(
      (await write("get_category_spending", personal)).categories[0].percent,
      100,
    );
    assert.equal(
      (await write("get_category_spending", { ...month, scope: "Nest" }))
        .totalPaise,
      0,
    );
    assert.equal(
      (await write("get_spending_trends", personal)).spentPaise,
      3001,
    );
    assert.equal(
      (await write("get_person_spending", month)).people[0].sharePaise,
      3001,
    );
    const setting = { ...month, recurring: false, limitPaise: 3500 };
    const staleLimit = await write("request_set_personal_budget", {
      ...setting,
      idempotencyKey: randomUUID(),
    });
    assert.equal((await write("get_budgets", month)).Personal.limitPaise, null);
    await reviewed("request_set_personal_budget", setting);
    assert.equal(
      (await decide("approve", staleLimit.changeId)).status,
      "STALE",
    );
    await reviewed("request_set_nest_budget", setting);
    assert.equal((await write("get_budgets", month)).Nest.limitPaise, 3500);
    const status = await write("get_budget_status", month);
    assert.equal(status.budgets[0].status, "Near limit");
    assert.equal(status.budgets[0].remainingPaise, 499);
    await reviewed("request_remove_budget", { ...personal, recurring: false });
    assert.equal((await write("get_budgets", month)).Personal.limitPaise, null);
    for (const before of ["unknown", "9223372036854775808"]) {
      assert.equal(
        (await write("get_change_history", { stayId, before })).code,
        "INVALID_INPUT",
      );
    }
    const events = (await write("get_change_history", { stayId })).events;
    assert.ok(events.some((e: any) => e.entity === "Budget"));
    assert.ok(
      events.every(
        (e: any) =>
          !("after" in e) &&
          !("before" in e) &&
          !["Account", "Grant"].includes(e.entity),
      ),
    );
    assert.equal(
      (await write("get_change_history", { stayId, before: events.at(-1).id }))
        .events.length,
      0,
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
    for (const merchantId of ["cook", "homehelp", "staff-salary"]) {
      const blocked = await propose({
        ...add,
        merchantId,
        participantIds: undefined,
        idempotencyKey: randomUUID(),
      });
      assert.equal(blocked.code, "INVALID_INPUT");
    }
    const pending = await propose(add);
    assert.equal(pending.status, "PENDING", JSON.stringify(pending));
    assert.equal(
      pending.reviewUrl,
      origin + "/connected-apps?review=" + pending.changeId,
    );
    assert.equal(
      (await decide("review", pending.changeId)).reviewUrl,
      pending.reviewUrl,
    );
    assert.equal(
      (await decide("review", pending.changeId)).title,
      "Add expense",
    );
    assert.equal((await call("list_expenses", month)).expenses.length, 1);
    assert.deepEqual(await propose({ ...add, month: "2024-02" }), pending);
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
    const firstPage = await call("list_expenses", { ...month, limit: 1 });
    const continuation = {
      stayId,
      month: "2024-02",
      limit: 1,
      cursor: firstPage.nextCursor,
    };
    assert.equal(
      (await call("list_expenses", continuation)).expenses.length,
      1,
    );
    assert.equal(
      (await write("list_expenses", continuation)).code,
      "STALE_CURSOR",
    );
    const update = await write("request_update_expense", edit);
    const stale = await propose({
      ...add,
      revision: 2,
      idempotencyKey: randomUUID(),
    });
    assert.equal((await decide("approve", update.changeId)).status, "APPLIED");
    assert.equal((await decide("approve", stale.changeId)).status, "STALE");
    assert.equal(
      (await call("list_expenses", continuation)).code,
      "STALE_CURSOR",
    );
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
        role: "MEMBER",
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
    const rolling = await call("list_settlements", month);
    assert.equal(rolling.phase, "OPEN");
    assert.equal(rolling.method, "SIMPLIFIED");
    assert.equal(rolling.transfers[0].canRecord, true);
    assert.equal(
      (
        await write("request_record_payment", {
          ...month,
          revision: 6,
          toMemberId: lunch.payerId,
          amountPaise: 70001,
          idempotencyKey: randomUUID(),
        })
      ).code,
      "INVALID_INPUT",
    );
    await tx((q) =>
      q(
        `UPDATE "StayMonth" SET revision=revision+1,status='FINALIZED',"finalizedAt"=now() WHERE "stayId"=$1 AND month=$2`,
        [stayId, month.month],
      ),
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
    assert.equal(
      (await write("get_payment_history", month)).payments[0].appliedPaise,
      60000,
    );
    assert.deepEqual(
      (await write("get_outstanding_months", { stayId })).months,
      [{ month: month.month, owedPaise: 10000, receivablePaise: 0 }],
    );
    assert.deepEqual((await write("get_available_credits", month)).credits, []);
    const breakdown = await write("get_settlement_breakdown", month);
    assert.equal(breakdown.pendingPaise, 10000);
    assert.equal(breakdown.lines[0].expenseId, lunch.expenseId);
    assert.equal(
      (
        await write("request_remove_nestmate", {
          stayId,
          memberId: lunch.payerId,
          idempotencyKey: randomUUID(),
        })
      ).code,
      "OUTSTANDING_BALANCE",
    );
    assert.equal(
      (
        await write("request_set_personal_budget", {
          ...setting,
          idempotencyKey: randomUUID(),
        })
      ).code,
      "MONTH_LOCKED",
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
    // A guest can pay for residents while retaining a private ledger.
    const hosted = (await tx((q) =>
      nestAction(q, guest.id, {
        action: "create",
        name: "Visit",
        locality: "Test",
        person: "Host",
        date: "2024-01-01",
      }),
    )) as { id: string };
    const ticket = (await tx((q) =>
      nestAction(q, guest.id, {
        action: "add",
        stay: hosted.id,
        person: "Visitor",
        role: "GUEST",
        date: "2024-02-02",
      }),
    )) as { code: string };
    await tx((q) =>
      nestAction(q, user.id, { action: "join", code: ticket.code }),
    );
    const visitorToken = (
      await (
        await (
          await grant(
            "stays:read ledger:read availability:read expenses:write expenses:delete members:write budgets:read budgets:write reports:read history:read members:remove bills:read bills:write staff:read staff:salary:read staff:salary:write staff:attendance:read staff:attendance:write alerts:read",
            hosted.id,
          )
        )()
      ).json()
    ).access_token;
    const visit = { ...month, stayId: hosted.id };
    const guestUri = baseUri.replace(stayId, hosted.id);
    assert.equal(
      (await readResource(visitorToken, guestUri + "/summary")).nestTotalPaise,
      undefined,
    );
    assert.equal(
      (await readResource(visitorToken, guestUri + "/budgets")).Nest,
      undefined,
    );
    await unavailable(visitorToken, guestUri + "/spending/Nest/categories");
    const asGuest = (name: string, args: object) =>
      call(name, args, visitorToken);
    assert.ok(
      !(await rpcResult(visitorToken, "resources/list")).result.resources.some(
        (r: { uri: string }) => /\/(bills|staff|alerts|dues)(\/|$)/.test(r.uri),
      ),
    );
    for (const name of [
      "list_recurring_bills",
      "list_nest_staff",
      "get_pending_dues",
      "list_alerts",
    ])
      assert.equal(
        (await asGuest(name, { stayId: hosted.id })).code,
        "FORBIDDEN",
      );
    await unavailable(
      visitorToken,
      "hissanest://nests/" + hosted.id + "/staff",
    );
    const roster = (await asGuest("list_housemates", visit)).members;
    assert.equal(roster.length, 2);
    assert.equal(
      (await asGuest("get_availability_summary", visit)).members.length,
      1,
    );
    const host = roster.find(
      (m: { role: string }) => m.role === "ADMIN",
    ).memberId;
    assert.equal((await asGuest("get_budgets", visit)).Nest, undefined);
    assert.equal((await asGuest("get_budget_status", visit)).budgets.length, 1);
    assert.equal(
      (await asGuest("get_month_summary", visit)).nestTotalPaise,
      undefined,
    );
    assert.equal(
      (await asGuest("get_person_spending", visit)).people.length,
      1,
    );
    assert.equal(
      (await asGuest("get_spending_trends", { ...visit, scope: "Nest" })).code,
      "FORBIDDEN",
    );
    assert.equal(
      (await asGuest("get_settlement_breakdown", { ...visit, memberId: host }))
        .code,
      "FORBIDDEN",
    );
    assert.equal(
      (
        await asGuest("request_set_nest_budget", {
          ...setting,
          ...visit,
          idempotencyKey: randomUUID(),
        })
      ).code,
      "FORBIDDEN",
    );
    assert.equal(
      (
        await asGuest("request_remove_nestmate", {
          stayId: hosted.id,
          memberId: host,
          idempotencyKey: randomUUID(),
        })
      ).code,
      "FORBIDDEN",
    );
    const preview = await asGuest("preview_expense_split", {
      ...visit,
      kind: "RENT",
      title: "Rent",
      date: bill.date,
      amountPaise: 9000,
    });
    assert.deepEqual(preview.shares, { [host]: 9000 });
    const request = {
      ...add,
      ...visit,
      participantIds: [host],
      revision: 0,
      idempotencyKey: randomUUID(),
    };
    const proposal = await asGuest("request_add_expense", request);
    assert.equal(proposal.status, "PENDING");
    assert.equal((await asGuest("list_expenses", visit)).expenses.length, 0);
    assert.equal(
      (await decide("approve", proposal.changeId)).status,
      "APPLIED",
    );
    const [saved] = (await asGuest("list_expenses", visit)).expenses;
    assert.equal(saved.payerId, preview.payerId);
    assert.deepEqual(saved.shares, { [host]: request.amountPaise });
    const guestEdit = await asGuest("request_update_expense", {
      ...request,
      expenseId: saved.expenseId,
      revision: 1,
      amountPaise: 2000,
      idempotencyKey: randomUUID(),
    });
    assert.equal(
      (await decide("approve", guestEdit.changeId)).status,
      "APPLIED",
    );
    assert.equal(
      (await asGuest("list_expenses", visit)).expenses[0].amountPaise,
      2000,
    );
    const removed = await asGuest("request_remove_expense", {
      ...visit,
      revision: 2,
      expenseId: saved.expenseId,
      idempotencyKey: randomUUID(),
    });
    assert.equal((await decide("approve", removed.changeId)).status, "APPLIED");
    assert.equal((await asGuest("list_expenses", visit)).expenses.length, 0);
    assert.equal(
      (
        await asGuest("request_add_housemate", {
          stayId: hosted.id,
          person: "No",
          date: bill.date,
          role: "MEMBER",
          idempotencyKey: randomUUID(),
        })
      ).code,
      "FORBIDDEN",
    );
    await tx((q) =>
      nestAction(q, guest.id, {
        action: "removeMember",
        stay: hosted.id,
        member: preview.payerId,
      }),
    );
    assert.equal((await asGuest("list_expenses", visit)).code, "NOT_FOUND");
    await unavailable(visitorToken, guestUri + "/summary");
    const again = (await tx((q) =>
      nestAction(q, guest.id, {
        action: "add",
        stay: hosted.id,
        role: "GUEST",
        person: "Visitor",
        date: bill.date,
      }),
    )) as { code: string };
    await tx((q) =>
      nestAction(q, user.id, { action: "join", code: again.code }),
    );
    assert.equal((await asGuest("list_stays", {})).stays.length, 0);
    async function reviewed(name: string, args: object, invitation?: string) {
      const change = await write(name, {
        ...args,
        idempotencyKey: randomUUID(),
      });
      assert.equal(change.status, "PENDING", name + JSON.stringify(change));
      const response = await post("/oauth/consent", {
        action: "approve",
        id: change.changeId,
        invitation,
      });
      assert.equal(response.status, 200, name);
      const result = await response.json();
      assert.equal(result.status, "APPLIED", name);
      const status = await write("get_change_status", {
        changeId: change.changeId,
      });
      assert.equal(status.invitationCode, undefined);
      return result;
    }
    const payments = (await write("list_settlements", month))
      .reversiblePayments;
    assert.equal(payments.length, 1);
    await reviewed("request_undo_settlement", {
      ...month,
      revision: 8,
      paymentId: payments[0].paymentId,
    });
    assert.equal(
      (await call("list_settlements", month)).transfers[0].pendingPaise,
      70000,
    );
    await reviewed("request_record_payment", {
      ...month,
      toMemberId: lunch.payerId,
      revision: 9,
      amountPaise: 70000,
    });
    // Pre-existing surplus from before the cap.
    await tx((q) =>
      q(
        `UPDATE "Settlement" SET surplus=5000,remaining=5000 WHERE "stayId"=$1 AND month=$2`,
        [stayId, month.month],
      ),
    );
    assert.deepEqual(
      (await write("get_outstanding_months", { stayId })).months,
      [],
    );
    assert.equal(
      (await write("get_payment_history", month)).payments[0].surplusPaise,
      5000,
    );
    const march = { stayId, month: "2024-03-01" };
    assert.equal(
      (await write("get_available_credits", march)).credits[0].remainingPaise,
      5000,
    );
    assert.equal(
      (
        await write("request_remove_nestmate", {
          stayId,
          memberId: lunch.payerId,
          idempotencyKey: randomUUID(),
        })
      ).code,
      "OUTSTANDING_BALANCE",
    );
    await tx((q) =>
      nestAction(q, guest.id, {
        action: "expense",
        stay: stayId,
        month: march.month,
        revision: 0,
        title: "Shared meal",
        kind: "FOOD",
        merchant: { id: "swiggy" },
        amount: 10000,
        participants: [member, lunch.payerId],
        date: march.month,
      }),
    );
    assert.equal(
      (await call("get_month_summary", march)).nestTotalPaise,
      10000,
    );

    assert.equal(
      (await write("get_payment_history", march)).payments[0].creditOrigin,
      month.month,
    );
    assert.deepEqual((await write("get_available_credits", march)).credits, []);
    const first = await reviewed("request_add_housemate", {
      stayId,
      person: "New",
      role: "GUEST",
      date: bill.date,
    });
    const newPerson = (await call("list_housemates", month)).members.find(
      (m: { name: string }) => m.name === "New",
    );
    const second = await reviewed("request_invitation", {
      stayId,
      memberId: newPerson.memberId,
    });
    assert.notEqual(first.invitationCode, second.invitationCode);
    await reviewed("request_change_role", {
      stayId,
      memberId: newPerson.memberId,
      role: "MEMBER",
    });
    assert.equal(
      (await call("list_housemates", month)).members.find(
        (m: { name: string }) => m.name === "New",
      ).role,
      "MEMBER",
    );
    await reviewed("request_remove_nestmate", {
      stayId,
      memberId: newPerson.memberId,
    });
    assert.ok(
      !(await call("list_housemates", month)).members.some(
        (m: any) => m.memberId === newPerson.memberId,
      ),
    );
    await reviewed("request_create_stay", {
      name: "Created",
      locality: "Test",
      person: "Jamie",
      date: bill.date,
    });
    const third = (await tx((q) =>
      nestAction(q, guest.id, {
        action: "create",
        name: "Third",
        person: "R",
        locality: "Test",
        date: bill.date,
      }),
    )) as { id: string };
    const join = (await tx((q) =>
      nestAction(q, guest.id, {
        action: "add",
        stay: third.id,
        role: "GUEST",
        person: "Jamie",
        date: bill.date,
      }),
    )) as { code: string };
    await reviewed("request_join_stay", {}, join.code);
    assert.equal((await call("list_stays")).stays.length, 1);
    await reviewed("request_transfer_admin", {
      stayId,
      memberId: lunch.payerId,
    });
    assert.equal((await call("list_stays")).stays[0].isAdmin, false);
    const history = await tx((q) =>
      q(
        "SELECT operation,source,before_data,after_data FROM audit_event WHERE actor=$1",
        [user.id],
      ),
    );
    assert.ok(
      history.some(
        (h) =>
          h.operation === "removeExpense" &&
          h.source.startsWith("MCP ·") &&
          h.before_data?.title,
      ),
    );
    assert.ok(!JSON.stringify(history).includes("hash"));
    assert.ok(!JSON.stringify(history).includes(first.invitationCode));

    // Dynamic registration, PKCE, persisted authorization, scope reduction and reuse detection.
    const chatGPT = "https://chatgpt.com/connector_platform_oauth_redirect";
    for (const bad of [
      "http://127.0.0.1.evil:2345/callback",
      "https://example.org/",
      chatGPT + "/",
      chatGPT + "?next=elsewhere",
      chatGPT.replace("chatgpt.com", "chatgpt.com.example.org"),
      chatGPT.replace("https:", "http:"),
      "http://localhost:2000/cb#x",
    ])
      assert.equal(
        (await post("/oauth/register", { redirect_uris: [bad] })).status,
        400,
      );
    for (const [client_name, redirect_uri] of [
      ["CLI", "http://127.0.0.1:34288/callback"],
      ["ChatGPT", chatGPT],
      ["Claude", "https://claude.ai/api/mcp/auth_callback"],
    ]) {
      const registered = await post("/oauth/register", {
        client_name,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        redirect_uris: [redirect_uri],
      });
      assert.equal(registered.status, 201);
      const { client_id } = await registered.json();
      const query = new URLSearchParams({
        ...params,
        client_id,
        redirect_uri,
        scope: "stays:read ledger:read expenses:write",
      }).toString();
      const auth = {
        action: "allow",
        query,
        stays: [stayId],
        refresh: true,
        scopes: ["stays:read", "ledger:read"],
      };
      assert.equal(
        (await post("/oauth/consent", { ...auth, scopes: ["members:write"] }))
          .status,
        403,
      );
      assert.equal(
        (
          await post("/oauth/consent", {
            ...auth,
            query: new URLSearchParams({
              ...params,
              client_id,
              redirect_uri:
                redirect_uri === chatGPT ? params.redirect_uri : chatGPT,
            }).toString(),
          })
        ).status,
        400,
      );
      const denied = new URL(
        (
          await (
            await post("/oauth/consent", { ...auth, action: "deny" })
          ).json()
        ).url,
      );
      assert.equal(denied.searchParams.get("iss"), origin);
      assert.equal(denied.searchParams.get("error"), "access_denied");
      const redirect = new URL(
        (await (await post("/oauth/consent", auth)).json()).url,
      );
      assert.equal(redirect.origin + redirect.pathname, redirect_uri);
      assert.equal(redirect.searchParams.get("iss"), origin);
      assert.equal(redirect.searchParams.get("state"), params.state);
      const code = redirect.searchParams.get("code")!;
      const exchange = (data: Record<string, string>) =>
        app(
          new Request(origin + "/oauth/token", {
            method: "POST",
            body: new URLSearchParams({ client_id, resource, ...data }),
          }),
        );
      const tokens = await (
        await exchange({
          grant_type: "authorization_code",
          redirect_uri,
          code,
          code_verifier: verifier,
        })
      ).json();
      assert.ok(tokens.refresh_token);
      assert.equal(tokens.scope, "stays:read ledger:read");
      const connection = (
        await (await post("/oauth/consent", { action: "connections" })).json()
      ).find((c: any) => c.client === client_id);
      assert.equal(
        (
          await post("/oauth/consent", {
            action: "restrict",
            id: connection.id,
            scopes: ["members:write"],
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await post("/oauth/consent", {
            action: "restrict",
            id: connection.id,
            scopes: ["stays:read"],
          })
        ).status,
        200,
      );
      const refresh = {
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
      };
      assert.equal(
        (await exchange({ ...refresh, client_id: params.client_id })).status,
        400,
      );
      const renewed = await (await exchange(refresh)).json();
      assert.equal(renewed.scope, "stays:read");
      await unavailable(renewed.access_token, baseUri + "/expenses");
      assert.notEqual(tokens.refresh_token, renewed.refresh_token);
      assert.equal((await rpc(tokens.access_token, "tools/list")).status, 401);
      assert.equal((await rpc(renewed.access_token, "tools/list")).status, 200);
      assert.equal((await exchange(refresh)).status, 400);
      assert.equal((await rpc(renewed.access_token, "tools/list")).status, 401);
    }
    const disabled = issuer(tx, origin, hash(secret), false);
    const metadata = await disabled(
      new Request(origin + "/.well-known/oauth-authorization-server"),
    );
    assert.equal((await metadata.json()).scopes_supported.length, 11);
    const pageIds = [
      stayId,
      other.id,
      (await create("Page three")).id,
      (await create("Page four")).id,
    ];
    const browseToken = (
      await (await (await grant("stays:read", pageIds))()).json()
    ).access_token;
    const firstResources = (await rpcResult(browseToken, "resources/list"))
      .result;
    assert.ok(firstResources.nextCursor);
    const secondResources = (
      await rpcResult(browseToken, "resources/list", {
        cursor: firstResources.nextCursor,
      })
    ).result;
    assert.equal(secondResources.nextCursor, undefined);
    const uris = [
      ...firstResources.resources,
      ...secondResources.resources,
    ].map((r) => r.uri);
    assert.equal(new Set(uris).size, uris.length);
    for (const id of pageIds)
      assert.ok(
        uris.some((uri) => uri.includes(id) && uri.endsWith("/nestmates")),
      );
    assert.equal(
      (
        await rpcResult(token, "resources/list", {
          cursor: firstResources.nextCursor,
        })
      ).error.code,
      -32602,
    );
    // A separate Nest and OAuth grant keep the settlement fixture independent.
    {
      const { id: stayId } = await create("Resident tools");
      const today = indiaToday(),
        month = today.slice(0, 7) + "-01",
        base = { stayId },
        m = { stayId, month };
      const all = (
        await (
          await (
            await grant(
              "stays:read ledger:read expenses:write bills:read bills:write staff:read staff:salary:read staff:salary:write staff:attendance:read staff:attendance:write alerts:read",
              stayId,
            )
          )()
        ).json()
      ).access_token;
      const onlyBills = (
        await (
          await (
            await grant("stays:read bills:read alerts:read", stayId)
          )()
        ).json()
      ).access_token;
      const run = (tool: string, args: object = base) => call(tool, args, all);
      const propose = async (tool: string, args: object) => {
        const input = { ...args, idempotencyKey: randomUUID() };
        const result = await run(tool, input);
        assert.equal(result.status, "PENDING", JSON.stringify(result));
        assert.deepEqual(await run(tool, input), result);
        const review = await decide("review", result.changeId);
        assert.doesNotMatch(JSON.stringify(review), /SECRET/);
        return result.changeId;
      };
      const approve = async (tool: string, args: object) => {
        const changeId = await propose(tool, args);
        const result = await decide("approve", changeId);
        assert.equal(result.status, "APPLIED", JSON.stringify(result));
        assert.deepEqual(await run("get_change_status", { changeId }), result);
        return result.receipt;
      };
      const awayId = randomUUID(),
        visitorId = randomUUID();
      await tx(async (q) => {
        await q(
          `INSERT INTO "StayMember" ("stayId",id,"displayName") VALUES ($1,$2,'Away'),($1,$3,'Guest')`,
          [stayId, awayId, visitorId],
        );
        await q(
          `INSERT INTO "MembershipPeriod" ("stayId","memberId","startsOn",responsibility) VALUES ($1,$2,$4,'MEMBER'),($1,$3,$4,'GUEST')`,
          [stayId, awayId, visitorId, month],
        );
        await q(
          `INSERT INTO "AvailabilityDay" ("stayId","memberId","periodStart",day,presence) VALUES ($1,$2,$3,$4,'AWAY')`,
          [stayId, awayId, month, today],
        );
      });
      const billId = randomUUID(),
        staffId = randomUUID();
      await tx(async (q) => {
        await q(
          'INSERT INTO "RecurringBill" ("stayId",id,profile) VALUES ($1,$2,$3)',
          [
            stayId,
            billId,
            {
              kind: "ELECTRICITY",
              merchant: "bescom",
              name: "Meter",
              account: "SECRET001",
              first: today,
              interval: 1,
              amount: null,
              notes: "SECRET",
            },
          ],
        );
        await q(
          'INSERT INTO "NestStaff" ("stayId",id,profile,start_date,"alertsFrom") VALUES ($1,$2,$3,$4,$5)',
          [
            stayId,
            staffId,
            {
              name: "Alex",
              roles: ["Cooking", "Cleaning"],
              phone: "SECRET",
              notes: "SECRET",
              due: 1,
            },
            month,
            month,
          ],
        );
        await q(
          'INSERT INTO "StaffSalary" ("stayId",staff,month,amount) VALUES ($1,$2,$3,5000)',
          [stayId, staffId, month],
        );
      });
      const root = "hissanest://nests/" + stayId + "/";
      for (const path of [
        "bills",
        "bills/" + month,
        "staff",
        "staff/" + month,
        "dues",
        "alerts",
      ]) {
        const data = await readResource(all, root + path);
        assert.doesNotMatch(
          JSON.stringify(data),
          /SECRET|account|phone|notes|photo/,
        );
        await unavailable(token, root + path);
      }
      assert.equal((await run("list_nest_staff")).staff.length, 1);
      assert.equal((await run("list_recurring_bills")).schedules.length, 1);
      assert.equal((await run("list_bill_invoices", m)).invoices.length, 1);
      assert.equal((await run("get_pending_dues")).knownTotalPaise, 5000);
      assert.equal((await run("get_pending_dues")).unknownCount, 1);
      assert.equal(
        (await call("get_pending_dues", base, onlyBills)).knownTotalPaise,
        0,
      );
      assert.equal(
        (await call("list_nest_staff", base, onlyBills)).code,
        "FORBIDDEN",
      );
      assert.equal((await run("list_alerts")).alerts.length, 2);
      assert.equal(
        (await run("list_alerts", { stayId: other.id })).code,
        "NOT_FOUND",
      );
      for (const table of ["BillOccurrence", "NestAlert"])
        assert.equal(
          (
            await tx((q) =>
              q(`SELECT 1 FROM "${table}" WHERE "stayId"=$1`, [stayId]),
            )
          ).length,
          0,
        );
      const cycle = { stayId, billId, period: month },
        versioned = { ...cycle, scheduleVersion: 1, version: 1 };
      assert.equal(
        (await run("preview_bill_payment", { ...cycle, date: today })).code,
        "PRECONDITION_FAILED",
      );
      const update = {
        ...versioned,
        due: today,
        issued: today,
        amountPaise: 2001,
      };
      await tx((q) =>
        q(
          `INSERT INTO "BillOccurrence" ("stayId",bill,period,profile,due,number) SELECT "stayId",id,$3,profile,$4,'SECRET-INVOICE' FROM "RecurringBill" WHERE "stayId"=$1 AND id=$2`,
          [stayId, billId, month, today],
        ),
      );
      const stale = await propose("request_update_bill_invoice", update);
      await approve("request_update_bill_invoice", update);
      assert.equal((await decide("approve", stale)).status, "STALE");
      assert.equal((await run("get_bill_invoice", cycle)).invoice.version, 2);
      assert.equal(
        (
          await tx((q) =>
            q(
              'SELECT number FROM "BillOccurrence" WHERE "stayId"=$1 AND period=$2',
              [stayId, month],
            ),
          )
        )[0].number,
        "SECRET-INVOICE",
      );
      assert.doesNotMatch(
        JSON.stringify(await run("get_bill_invoice", cycle)),
        /SECRET/,
      );
      const customSplit = { mode: "shares", values: { [awayId]: 2 } };
      const preview = await run("preview_bill_payment", {
        split: customSplit,
        ...cycle,
        date: today,
      });
      assert.deepEqual(
        Object.values(preview.shares).sort((x, y) => Number(x) - Number(y)),
        [667, 1334],
      );
      assert.ok(preview.shares[awayId]);
      assert.equal(preview.shares[visitorId], undefined);
      const payment = {
        ...versioned,
        split: customSplit,
        version: 2,
        month,
        revision: 0,
        date: today,
        amountPaise: 2001,
      };
      const receipt = await approve("request_record_bill_payment", payment);
      assert.ok(receipt.expenseId);
      const link = {
        ...versioned,
        month,
        revision: 1,
        expenseId: receipt.expenseId,
      };
      await approve("request_unlink_bill_expense", { ...link, version: 3 });
      assert.equal((await run("get_bill_invoice", cycle)).invoice.paid, false);
      await approve("request_link_bill_expense", { ...link, version: 4 });
      assert.equal((await run("get_bill_invoice", cycle)).invoice.paid, true);
      const mark = { stayId, staffId, date: today, status: "Present" };
      const conflict = await propose("request_mark_staff_attendance", {
        ...mark,
        status: "Leave",
      });
      await approve("request_mark_staff_attendance", mark);
      assert.equal((await decide("approve", conflict)).status, "STALE");
      assert.equal(
        (await run("get_staff_attendance", { ...m, staffId })).counts.Present,
        1,
      );
      const association = {
        staffId,
        period: month,
        version: 1,
        method: "Cash",
      };
      const salary = {
        ...m,
        ...association,
        date: today,
        amountPaise: 3000,
        revision: 1,
      };
      const partial = await approve("request_record_staff_payment", {
        ...salary,
        split: { mode: "amount", values: { [awayId]: 1501 } },
      });
      assert.ok(partial.expenseId);
      const salaryLink = { ...m, revision: 2, expenseId: partial.expenseId };
      await approve("request_update_staff_expense_link", {
        ...salaryLink,
        next: null,
      });
      await approve("request_update_staff_expense_link", {
        ...salaryLink,
        next: association,
      });
      assert.equal(
        (await run("get_staff_salary_statement", m)).statements[0].pendingPaise,
        2000,
      );
      assert.equal(
        (
          await run("request_record_staff_payment", {
            ...salary,
            revision: 2,
            idempotencyKey: randomUUID(),
          })
        ).code,
        "PRECONDITION_FAILED",
      );
      await approve("request_record_staff_payment", {
        ...salary,
        amountPaise: 2000,
        revision: 2,
      });
      assert.equal((await run("list_alerts")).alerts.length, 0);
      assert.equal(
        (await run("list_alerts", { ...base, resolved: true })).alerts.length,
        2,
      );
      const recorded = (await run("list_expenses", m)).expenses;
      assert.equal(recorded.length, 3);
      assert.deepEqual(
        recorded.find(
          (e: { expenseId: string }) => e.expenseId === receipt.expenseId,
        ).shares,
        preview.shares,
      );
      assert.equal(
        recorded.find(
          (e: { expenseId: string }) => e.expenseId === partial.expenseId,
        ).shares[awayId],
        1501,
      );
      const participantIds = Object.keys(preview.shares);
      const purchase = {
        ...m,
        date: today,
        title: "Dinner",
        participantIds,
        amountPaise: 10001,
        split: { mode: "percentage", values: { [awayId]: 2500 } },
      };
      const estimate = await run("preview_expense_split", {
        ...purchase,
        kind: "FOOD",
      });
      assert.equal(estimate.shares[awayId], 2500);
      const saved = await approve("request_add_expense", {
        ...purchase,
        revision: 3,
        merchantId: "swiggy",
      });
      assert.deepEqual(
        (await run("get_expense", { ...m, expenseId: saved.expenseId })).expense
          .shares,
        estimate.shares,
      );
      const denied = await propose("request_mark_staff_attendance", {
        ...mark,
        status: null,
      });
      await tx((q) =>
        q(
          `UPDATE mcp_grant SET scopes=array_remove(scopes,'staff:attendance:write') WHERE id=(SELECT grant_id FROM mcp_change WHERE id=$1)`,
          [denied],
        ),
      );
      assert.equal(
        (await post("/oauth/consent", { action: "approve", id: denied }))
          .status,
        403,
      );
      assert.equal(
        (await run("get_change_status", { changeId: denied })).code,
        "NOT_FOUND",
      );
      assert.equal(
        (await run("get_staff_attendance", { ...m, staffId })).counts.Present,
        1,
      );
    }
    const historyUri = "hissanest://nests/" + stayId + "/history";
    const historyPage = await readResource(access, historyUri);
    assert.ok(historyPage.nextUri?.startsWith(historyUri + "?before="));
    const more = await readResource(access, historyPage.nextUri);
    assert.ok(
      more.events.length > 0 &&
        Number(more.events[0].id) < Number(historyPage.events.at(-1).id),
    );
    const connections = await (
      await post("/oauth/consent", { action: "connections" })
    ).json();
    for (const { id } of connections)
      await post("/oauth/consent", { action: "disconnect", id });
    assert.equal((await rpc(token, "tools/list")).status, 401);
    assert.equal(
      (await rpc(token, "resources/read", { uri: "hissanest://guide" })).status,
      401,
    );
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
}
