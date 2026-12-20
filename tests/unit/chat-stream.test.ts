import { test } from "node:test";
import assert from "node:assert/strict";
import { readChat } from "../../src/client/chat-stream.ts";
import { streamChat } from "../../src/server/chat-stream.ts";

test("the browser decodes fragmented UTF-8, combines frames and requires a final reply", async () => {
  const headers = { "content-type": "application/x-ndjson" };
  const events = [
    { type: "tool", name: "get_balances" },
    { type: "delta", text: "₹5\npaid" },
  ];
  const done = {
    type: "done",
    reply: { text: "₹5\npaid", sources: ["get_balances"] },
  };
  const data = Buffer.from(
    [...events, done].map((e) => JSON.stringify(e) + "\n").join(""),
  );
  const received: unknown[] = [];
  const result = await readChat(
    new Response(
      new ReadableStream({
        start(c) {
          const split = data.indexOf("₹") + 1;
          c.enqueue(data.subarray(0, split));
          c.enqueue(data.subarray(split));
          c.close();
        },
      }),
      { headers },
    ),
    (e) => received.push(e),
  );
  assert.deepEqual(received, events);
  assert.deepEqual(result, done);
  await assert.rejects(
    readChat(
      new Response(JSON.stringify(events[1]) + "\n", { headers }),
      () => {},
    ),
    /Interrupted/,
  );
});
test("cancelling an answer stops generation and stream failures preserve safe retry statuses", async () => {
  let signal: AbortSignal | undefined;
  const response = streamChat(
    async (emit, abort) => {
      signal = abort;
      emit({ type: "delta", text: "First" });
      await new Promise<void>((resolve) =>
        abort.addEventListener("abort", () => resolve()),
      );
      throw Error("cancelled");
    },
    () => 504,
  );
  const reader = response.body!.getReader();
  await reader.read();
  await reader.cancel();
  assert.ok(signal?.aborted);
  const unavailable = streamChat(
    async () => {
      throw Error("private details");
    },
    () => 424,
  );
  assert.deepEqual(await readChat(unavailable, () => {}), {
    type: "error",
    status: 424,
  });
});

import { activityRows } from "../../src/server/chat-activity.ts";
test("tool activity shows named INR results and only safe request fields", () => {
  const names = new Map([["private-member", "You"]]);
  const args = {
    month: "2026-12-01",
    stayId: "private-stay",
    idempotencyKey: "private-key",
    revision: 10,
  };
  const trace = activityRows(
    "get_balances",
    args,
    {
      balances: [
        {
          memberId: "private-member",
          paidPaise: 10000,
          sharePaise: 12001,
          netPaise: -2001,
        },
      ],
      token: "private-token",
    },
    names,
  );
  assert.deepEqual(trace.input, [["Month", "December 2026"]]);
  assert.deepEqual(trace.output, [
    ["You · Paid", "₹100.00"],
    ["You · Share", "₹120.01"],
    ["You · Net", "-₹20.01"],
  ]);
  const payment = activityRows(
    "request_record_payment",
    { ...args, toMemberId: "private-payee", amountPaise: 60000 },
    { status: "PENDING", reviewUrl: "private-review" },
    names,
  );
  assert.deepEqual(payment.output, [["Proposal", "Ready for review"]]);
  assert.ok(
    payment.input.some(
      ([key, value]) => key === "Amount" && value === "₹600.00",
    ),
  );
  assert.ok(!JSON.stringify([trace, payment]).includes("private"));
});
