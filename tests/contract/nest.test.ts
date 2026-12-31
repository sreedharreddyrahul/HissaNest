import { api } from "../../src/client/api.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { nestRequest, responses, failure } from "../../src/contracts/nest.ts";

const stay = "00000000-0000-4000-8000-000000000001";
const month = "2028-02-01";

test("calendar writes require a month start, revision and known day symbols", () => {
  const save = {
    action: "save",
    stay,
    month,
    revision: 0,
    days: "-HA" + "?".repeat(26),
  };
  assert.deepEqual(nestRequest.parse(save), save);
  for (const change of [
    { month: "2028-02-02" },
    { revision: -1 },
    { revision: undefined },
    { days: "X".repeat(29) },
    { action: "overwrite" },
  ]) {
    assert.equal(nestRequest.safeParse({ ...save, ...change }).success, false);
  }
});

test("expense amounts are positive integer paise", () => {
  const bill = {
    action: "expense",
    stay,
    month,
    revision: 2,
    title: "Rent",
    kind: "RENT",
    merchant: { id: "rent" },
    date: month,
    participants: [stay],
    amount: 101,
  };
  assert.deepEqual(nestRequest.parse(bill), bill);
  for (const merchant of [undefined, null, { name: "Rent" }])
    assert.equal(nestRequest.safeParse({ ...bill, merchant }).success, false);
  for (const amount of [0, -1, 1.1, "101"]) {
    assert.equal(nestRequest.safeParse({ ...bill, amount }).success, false);
  }
});

test("a member summary cannot include private dates or account identifiers", () => {
  const member = {
    id: stay,
    name: "Sam",
    role: "MEMBER",
    start: month,
    end: null,
    linked: true,
    home: 12,
    away: 3,
  };
  const view = {
    showDirectBalances: false,
    settlementDay: null,
    opensOn: month,
    settlementOpen: true,
    direct: false,
    methodFixed: false,
    members: [member],
    revision: 0,
    locked: false,
    expenses: [],
    transfers: [],
  };
  assert.deepEqual(responses.read.parse(view), view);
  assert.equal(
    responses.read.safeParse({ ...view, adjustments: [] }).success,
    false,
  );
  for (const extra of [{ dates: "1H" }, { accountId: stay }]) {
    assert.equal(
      responses.read.safeParse({ ...view, members: [{ ...member, ...extra }] })
        .success,
      false,
    );
  }
  assert.equal(
    failure.safeParse({ error: 403, details: "private" }).success,
    false,
  );
});

test("the browser sends a same-origin save and surfaces a stale revision", async (t) => {
  const data = {
    action: "save",
    stay,
    month,
    revision: 0,
    days: "?".repeat(29),
  } as const;
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async (url: string, init: RequestInit) => {
      assert.equal(url, "/api/stay");
      assert.equal(init.method, "POST");
      const headers = new Headers(init.headers);
      assert.equal(headers.get("x-hissanest"), "1");
      assert.equal(headers.get("content-type"), "application/json");
      assert.deepEqual(nestRequest.parse(JSON.parse(String(init.body))), data);
      return Response.json({ error: 409 }, { status: 409 });
    },
  );
  await assert.rejects(api(data), { status: 409 });
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("Google is the only sign-in path and legacy credential enrollment is disabled", () => {
  for (const request of [
    { action: "begin", signup: true },
    { action: "begin", signup: false },
    { action: "beginBackup" },
    { action: "finish", response: { id: "old" } },
  ]) {
    assert.equal(nestRequest.safeParse(request).success, false);
  }
  assert.ok(
    nestRequest.safeParse({ action: "googleStart", intent: "continue" })
      .success,
  );
  assert.equal(
    nestRequest.safeParse({ action: "preview", code: "bad" }).success,
    false,
  );
  assert.equal(
    nestRequest.safeParse({ action: "googleStart", intent: "merge" }).success,
    false,
  );
  assert.equal(
    responses.preview.safeParse({
      stay: "Lakeview",
      person: "Sky",
      inviter: "A",
      accountId: stay,
    }).success,
    false,
  );
});

test("payments require a month, recipient, revision, integer paise and explicit selection list", () => {
  const payment = {
    action: "recordPayment",
    stay,
    month,
    revision: 2,
    to: stay,
    amount: 500,
    expenses: [],
  };
  assert.deepEqual(nestRequest.parse(payment), payment);
  for (const change of [
    { month: undefined },
    { month: "2025-05-04" },
    { revision: undefined },
    { to: undefined },
    { amount: 0 },
    { amount: 1.5 },
    { expenses: undefined },
    { action: "settle" },
  ])
    assert.equal(
      nestRequest.safeParse({ ...payment, ...change }).success,
      false,
    );
});
