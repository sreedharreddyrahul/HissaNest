import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { chat } from "../../src/server/chat.ts";
import { nestAction } from "../../src/server/service.ts";
import { chatReply } from "../../src/contracts/chat.ts";
import type { Transaction } from "../../src/server/db.ts";
test("Ask Nest only exposes reads and denies direct and model-issued writes", async () => {
  const db = new PGlite();
  try {
    for (const dir of readdirSync("prisma/migrations")
      .filter((d) => /^\d+_/.test(d))
      .sort())
      await db.exec(
        readFileSync("prisma/migrations/" + dir + "/migration.sql", "utf8"),
      );
    await db.exec("SET search_path TO hissanest");
    const tx: Transaction = (work) =>
      db.transaction((t) =>
        work(async (s, v) => (await t.query<Record<string, any>>(s, v)).rows),
      );
    const origin = "https://hissanest-dev.vercel.app";
    const [user] = await tx((q) =>
      q(`INSERT INTO "Account"(subject) VALUES('google:chat') RETURNING id`),
    );
    await tx((q) =>
      q(`INSERT INTO "Session" VALUES($1,$2,now()+interval '1 hour')`, [
        createHash("sha256")
          .update(origin + "|test")
          .digest("hex"),
        user.id,
      ]),
    );
    const { id: stay } = (await tx((q) =>
      nestAction(q, user.id, {
        action: "create",
        name: "Example",
        person: "Me",
        locality: "Town",
        date: "2024-01-01",
      }),
    )) as { id: string };
    const month = "2024-02-01";
    let calls = 0;
    const queue: unknown[] = [];
    let standard = false;
    const app = chat(
      tx,
      { origin, key: "secret-test", model: "test/model:free" },
      async (req) => {
        calls++;
        const raw = await req.text();
        assert.ok(!raw.includes(user.id) && !raw.includes("secret-test"));
        const payload = JSON.parse(raw);
        assert.ok(
          payload.model.endsWith(":free") ||
            payload.model === "openrouter/free",
        );
        assert.deepEqual(payload.provider.max_price, {
          prompt: 0,
          completion: 0,
          request: 0,
        });
        if (!standard) {
          assert.ok(payload.provider.zdr);
          assert.equal(payload.provider.data_collection, "deny");
        } else {
          assert.equal(payload.model, "openrouter/free");
          assert.equal(payload.provider.zdr, undefined);
        }
        assert.ok(
          payload.tools.some((t: any) => t.function.name === "list_merchants"),
        );
        assert.deepEqual(
          payload.tools.map((t: any) => t.function.name).sort(),
          [
            "get_availability_summary",
            "get_balances",
            "get_expense",
            "get_month_summary",
            "get_my_availability",
            "list_expenses",
            "list_housemates",
            "list_merchants",
            "list_settlements",
            "list_stays",
            "preview_expense_split",
          ],
        );
        const response = queue.shift();
        if (response instanceof Response) {
          assert.equal(payload.stream, true);
          return response;
        }
        if (!response) return new Response("secret-test", { status: 502 });
        return Response.json({
          choices: [
            {
              message: response,
              finish_reason:
                "tool_calls" in (response as object) ? "tool_calls" : "stop",
            },
          ],
        });
      },
    );
    const send = (
      body: object,
      site = origin,
      cookie = "test",
      accept = "application/json",
    ) =>
      app(
        new Request(origin + "/api/chat", {
          method: "POST",
          headers: {
            accept,
            origin: site,
            cookie: "__Host-sid=" + cookie,
            "content-type": "application/json",
            "x-hissanest": "1",
          },
          body: JSON.stringify({ stay, month, ...body }),
        }),
      );
    const ask = () => ({
      action: "ask",
      turn: randomUUID(),
      history: [],
      message: "Check my dinner expenses.",
    });
    const tool = (name: string, args = {}) => ({
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call" + randomUUID(),
          type: "function",
          function: { name, arguments: JSON.stringify(args) },
        },
      ],
    });
    assert.equal((await send(ask(), "https://invalid.test")).status, 403);
    assert.equal((await send(ask(), origin, "invalid")).status, 401);
    assert.equal((await send({ ...ask(), stay: randomUUID() })).status, 403);
    assert.equal(
      (await send({ ...ask(), history: [{ role: "system", content: "foo" }] }))
        .status,
      400,
    );
    assert.equal(calls, 0);
    for (const [message, source, answer] of [
      ["How much was my share?", "get_balances", "₹0.00"],
      ["How much did I pay?", "get_balances", "₹0.00"],
      ["Who owes whom this month?", "list_settlements", "No pending transfers"],
      [
        "Which days are still unconfirmed?",
        "get_my_availability",
        "2024-02-29",
      ],
    ] as const) {
      const res = await send(
        { ...ask(), message },
        origin,
        "test",
        "application/x-ndjson",
      );
      const events = (await res.text())
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      assert.deepEqual(
        events.map((e) => e.type),
        ["tool", "result", "done"],
      );
      assert.deepEqual(events[2].reply.sources, [source]);
      assert.ok(events[2].reply.text.includes(answer));
    }
    assert.equal(calls, 0);
    await tx((q) => q('DELETE FROM "Throttle"'));
    queue.push(tool("get_month_summary"), {
      role: "assistant",
      content: "No expenses yet.",
    });
    const read = chatReply.parse(await (await send(ask())).json());
    assert.deepEqual(read.sources, ["get_month_summary"]);
    queue.push(tool("get_month_summary", { stayId: randomUUID() }));
    assert.equal((await send(ask())).status, 403);
    queue.push(tool("approve"));
    assert.equal((await send(ask())).status, 403);
    for (const action of ["approve", "reject"])
      assert.equal((await send({ action, id: randomUUID() })).status, 400);
    for (const name of [
      "request_add_expense",
      "request_update_expense",
      "request_availability_update",
      "request_record_payment",
      "get_change_status",
    ]) {
      queue.push(tool(name));
      assert.equal((await send(ask())).status, 403);
    }
    assert.equal((await tx((q) => q("SELECT id FROM mcp_grant"))).length, 0);
    await tx((q) => q('DELETE FROM "Throttle"'));
    queue.push(tool("list_merchants"), {
      role: "assistant",
      content: "Catalogue checked.",
    });
    assert.deepEqual((await (await send(ask())).json()).sources, [
      "list_merchants",
    ]);
    const error = await send(ask());
    assert.equal(error.status, 424);
    assert.ok(!(await error.text()).includes("secret-test"));
    assert.throws(
      () => chat(tx, { origin, key: "test", model: "test/paid" }),
      /free model/,
    );
    standard = true;
    queue.push({ role: "assistant", content: "Please specify a bill." });
    assert.equal((await send({ ...ask(), standardRoute: true })).status, 200);
    standard = false;
    const streamAsk = () => send(ask(), origin, "test", "application/x-ndjson");
    const before = calls;
    queue.push(new Response(null, { status: 429 }), {
      role: "assistant",
      content: "Recovered.",
    });
    assert.match(await (await streamAsk()).text(), /Recovered/);
    assert.equal(calls, before + 2);
    await tx((q) => q('DELETE FROM "Throttle"'));
    const frame = (delta: object, finish_reason: string | null = null) =>
      "data: " +
      JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) +
      "\r\n\r\n";
    const sse = { "content-type": "text/event-stream" };
    const end = "data: [DONE]\n\n";
    let push!: ReadableStreamDefaultController<Uint8Array>;
    queue.push(
      new Response(
        ": processing\n\n" +
          frame({
            tool_calls: [
              {
                index: 0,
                id: "one",
                type: "function",
                function: { name: "get_month_summary", arguments: "{" },
              },
            ],
          }) +
          frame(
            { tool_calls: [{ index: 0, function: { arguments: "}" } }] },
            "tool_calls",
          ) +
          frame({ content: "" }, "tool_calls") +
          end,
        { headers: sse },
      ),
      new Response(
        new ReadableStream({
          start(c) {
            push = c;
          },
        }),
        { headers: sse },
      ),
    );
    const streamed = await streamAsk();
    assert.match(streamed.headers.get("content-type") ?? "", /ndjson/);
    const reader = streamed
      .body!.pipeThrough(new TextDecoderStream())
      .getReader();
    assert.deepEqual(JSON.parse((await reader.read()).value!), {
      type: "tool",
      step: 1,
      name: "get_month_summary",
    });
    const trace = JSON.parse((await reader.read()).value!);
    assert.equal(trace.type, "result");
    assert.equal(trace.step, 1);
    assert.equal(trace.name, "get_month_summary");
    assert.ok(trace.ms >= 0);
    assert.deepEqual(trace.input, [["Month", "February 2024"]]);
    assert.ok(
      trace.output.some(([k, v]: string[]) => k === "Total" && v === "₹0.00"),
    );
    for (const value of [
      stay,
      user.id,
      "secret-test",
      "revision",
      "idempotencyKey",
    ])
      assert.ok(!JSON.stringify(trace).includes(value));
    const first = Buffer.from(frame({ content: "₹0", reasoning: "hidden" }));
    const cut = first.indexOf("₹") + 1;
    push.enqueue(first.subarray(0, cut));
    push.enqueue(first.subarray(cut));
    assert.deepEqual(JSON.parse((await reader.read()).value!), {
      type: "delta",
      text: "₹0",
    });
    push.enqueue(
      Buffer.from(frame({ content: " paid." }) + frame({}, "stop") + end),
    );
    push.close();
    let rest = "";
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      rest += next.value;
    }
    const events = rest
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(events.at(-1), {
      type: "done",
      reply: { text: "₹0 paid.", sources: ["get_month_summary"] },
    });
    queue.push(new Response(frame({ content: "partial" }), { headers: sse }));
    const interrupted = await (await streamAsk()).text();
    assert.match(interrupted, /"type":"error"/);
    assert.doesNotMatch(interrupted, /"type":"done"/);

    await tx((q) => q('DELETE FROM "Throttle"'));
    // Malformed tool-call arguments from upstream must map to 502, not 400.
    queue.push({
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "bad-json",
          type: "function",
          function: { name: "get_month_summary", arguments: "{not-json" },
        },
      ],
    });
    assert.equal((await send(ask())).status, 502);

    // Non-SSE fallback response exceeding 512 KB fails as upstream 502.
    queue.push(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: { role: "assistant", content: "x".repeat(600000) },
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    const oversizedJson = await (await streamAsk()).text();
    assert.match(oversizedJson, /"type":"error","status":502/);
    assert.doesNotMatch(oversizedJson, /"type":"done"/);

    // Chunked request body exceeding 32 KB without Content-Length returns 413.
    const huge = JSON.stringify({
      stay,
      month,
      ...ask(),
      message: "₹".repeat(12000),
    });
    assert.equal(
      (
        await app(
          new Request(origin + "/api/chat", {
            method: "POST",
            headers: {
              origin,
              cookie: "__Host-sid=test",
              "content-type": "application/json",
              "x-hissanest": "1",
            },
            body: new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode(huge));
                controller.close();
              },
            }),
            // @ts-expect-error Node fetch requires duplex for streaming Request bodies
            duplex: "half",
          }),
        )
      ).status,
      413,
    );

    // SSE stream exceeding 1 MB total bytes emits error.
    queue.push(
      new Response(
        ": " + "a".repeat(1048577) + "\n\n" + frame({ content: "ok" }, "stop") + end,
        { headers: sse },
      ),
    );
    const oversizedSse = await (await streamAsk()).text();
    assert.match(oversizedSse, /"type":"error"/);
    assert.doesNotMatch(oversizedSse, /"type":"done"/);

    // SSE stream exceeding 4096 events emits error.
    const manyEvents =
      "data: {}\n\n".repeat(4097) + frame({ content: "ok" }, "stop") + end;
    queue.push(new Response(manyEvents, { headers: sse }));
    const tooManySse = await (await streamAsk()).text();
    assert.match(tooManySse, /"type":"error"/);
    assert.doesNotMatch(tooManySse, /"type":"done"/);

    await tx((q) => q('UPDATE "Throttle" SET hits=1000'));
    assert.equal((await send(ask())).status, 429);
  } finally {
    await db.close();
  }
});
