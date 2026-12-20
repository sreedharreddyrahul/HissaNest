import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { chat } from "../../src/server/chat.ts";
import { nestAction } from "../../src/server/service.ts";
import { chatReply } from "../../src/contracts/chat.ts";
import type { Transaction } from "../../src/server/db.ts";
test("Ask Nest scopes in-process MCP calls and requires an independent review", async () => {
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
    const app = chat(
      tx,
      { origin, key: "secret-test", model: "test/model:free", writes: true },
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
        if (payload.model === "test/model:free") {
          assert.ok(payload.provider.zdr);
          assert.equal(payload.provider.data_collection, "deny");
        } else assert.equal(payload.model, "openrouter/free");
        assert.ok(
          payload.tools.some((t: any) => t.function.name === "list_merchants"),
        );
        assert.ok(
          !payload.tools.some((t: any) => t.function.name === "approve"),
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
      message: "How much did I pay?",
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
    const change = { ...ask(), message: "Mark me away on February 3" };
    queue.push(
      tool("request_availability_update", {
        ranges: [{ start: "2024-02-03", end: "2024-02-03", status: "AWAY" }],
      }),
    );
    const proposal = chatReply.parse(await (await send(change)).json());
    assert.ok(proposal.review);
    const count = async () =>
      Number(
        (await tx((q) => q('SELECT count(*) FROM "AvailabilityDay"')))[0].count,
      );
    assert.equal(await count(), 0);
    const decision = { action: "approve", id: proposal.review.id };
    assert.equal((await send(decision, origin, "invalid")).status, 401);
    assert.equal(
      (await send({ ...decision, month: "2024-03-01" })).status,
      403,
    );
    for (let i = 0; i < 2; i++)
      assert.equal((await (await send(decision)).json()).status, "APPLIED");
    assert.equal(await count(), 1);
    const error = await send(ask());
    assert.equal(error.status, 424);
    assert.ok(!(await error.text()).includes("secret-test"));
    assert.throws(
      () => chat(tx, { origin, key: "test", model: "test/paid", writes: true }),
      /free model/,
    );
    queue.push({ role: "assistant", content: "Please specify a bill." });
    assert.equal((await send({ ...ask(), standardRoute: true })).status, 200);
    const streamAsk = () => send(ask(), origin, "test", "application/x-ndjson");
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
    await tx((q) => q('UPDATE "Throttle" SET hits=1000'));
    assert.equal((await send(ask())).status, 429);
  } finally {
    await db.close();
  }
});
