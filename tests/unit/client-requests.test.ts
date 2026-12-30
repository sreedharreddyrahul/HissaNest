import test from "node:test";
import assert from "node:assert/strict";
import { api } from "../../src/client/api.ts";
import { money } from "../../src/client/money.ts";

const finalize = {
  action: "finalize",
  stay: "test",
  month: "2026-01-01",
  revision: 4,
} as const;
test("repeated financial submissions share a lock released on completion", async (t) => {
  let resolve!: (r: Response) => void;
  const response = new Promise<Response>((done) => {
    resolve = done;
  });
  const mock = t.mock.method(globalThis, "fetch", () => response);
  const first = api(finalize);
  await assert.rejects(api(finalize), /progress/);
  assert.equal(mock.mock.callCount(), 1);
  resolve(Response.json({}));
  await first;
  mock.mock.mockImplementation(() => Promise.resolve(Response.json({})));
  await api({ ...finalize, revision: 5 });
  assert.equal(mock.mock.callCount(), 2);
});
test("lost responses never replay writes and require the current ledger revision", async (t) => {
  const actions: string[] = [];
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async (_: unknown, init: RequestInit) => {
      const { action } = JSON.parse(String(init.body));
      actions.push(action);
      if (actions.length === 1) throw new Error("offline");
      return Response.json(action === "read" ? { revision: 5 } : {});
    },
  );
  await assert.rejects(api(finalize), /confirm/);
  assert.equal(mock.mock.callCount(), 1);
  await assert.rejects(api(finalize), /changed/);
  assert.deepEqual(actions, ["finalize", "read"]);
  await api({ ...finalize, revision: 5 });
  assert.deepEqual(actions, ["finalize", "read", "read", "finalize"]);
});
test("aborting a section read cancels its request without blocking the next read", async (t) => {
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", async (_: unknown, init: RequestInit) => {
    if (init.signal?.aborted) throw init.signal.reason;
    return Response.json([]);
  });
  controller.abort();
  await assert.rejects(api({ action: "list" }, controller.signal));
  assert.deepEqual(await api({ action: "list" }), []);
});
test("currency formatting preserves Indian grouping, sign handling and paise", () => {
  assert.equal(money(-12345678), "₹1,23,456.78");
  assert.equal(money(0), "₹0.00");
  assert.equal(money(1), "₹0.01");
});
