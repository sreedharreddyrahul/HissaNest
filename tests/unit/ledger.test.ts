import assert from "node:assert/strict";
import test from "node:test";
import {
  balances,
  equal,
  plan,
  type Expense,
} from "../../src/domain/ledger.ts";

test("odd paise follow stable member IDs and settlement clears every balance", () => {
  const shares = equal(10001, ["b", "a", "c"]);
  assert.deepEqual(shares, { a: 3334, b: 3334, c: 3333 });
  const net = balances([
    {
      id: "bill",
      title: "Rent",
      kind: "RENT",
      date: "2026-12-01",
      payer: "c",
      amount: 10001,
      shares,
    },
  ]);
  const transfers = plan(net);
  assert.deepEqual(transfers, [
    { from: "a", to: "c", amount: 3334, paid: false },
    { from: "b", to: "c", amount: 3334, paid: false },
  ]);
  for (const { from, to, amount } of transfers) {
    net.set(from, net.get(from)! + amount);
    net.set(to, net.get(to)! - amount);
  }
  assert.deepEqual(plan(net), []);
});

import {
  settlementGroups,
  splitBreakdown,
} from "../../src/domain/settlements.ts";
test("a debtor's history reconciles their shares and advances across recipients", () => {
  const base = { kind: "FOOD" as const, date: "2026-12-01", title: "Dinner" };
  const expenses: Expense[] = [
    { ...base, id: "1", payer: "b", amount: 501, shares: { a: 501 } },
    { ...base, id: "2", payer: "c", amount: 300, shares: { a: 300 } },
    { ...base, id: "3", payer: "a", amount: 200, shares: { a: 100, b: 100 } },
    { ...base, id: "4", payer: "b", amount: 100, shares: { c: 100 } },
  ];
  const [group] = settlementGroups(plan(balances(expenses)));
  assert.equal(group.from, "a");
  assert.equal(group.total, 701);
  assert.equal(group.recipients.length, 2);
  const rows = splitBreakdown(expenses, "a");
  assert.deepEqual(
    rows.map((r) => r.due),
    [501, 300, -100],
  );
  assert.equal(
    rows.reduce((sum, r) => sum + r.due, 0),
    group.total,
  );
});

import {
  shareStatus,
  directSettlements,
  estimatePayments,
  outstanding,
} from "../../src/domain/settlements.ts";
test("share status follows explicit selections until every recipient is covered", () => {
  const receipt = {
    amount: 100,
    surplus: 0,
    origin: null,
    expenses: ["lunch"],
    at: "2025-01-01T00:00:00Z",
  };
  const payments = [
    { from: "a", to: "b", amount: 100, paid: true, receipts: [receipt] },
    {
      from: "a",
      to: "c",
      amount: 300,
      paid: false,
      receipts: [{ ...receipt, expenses: [] }],
    },
  ];
  const [partial] = settlementGroups(payments);
  assert.equal(partial.pending, 200);
  assert.equal(shareStatus(partial, "lunch"), "Paid");
  assert.equal(shareStatus(partial, "tea"), "Unmarked");
  payments[1].paid = true;
  assert.equal(shareStatus(settlementGroups(payments)[0], "tea"), "Paid");
});
test("credit estimates only reduce the matching recipient's remaining balance", () => {
  const transfers = estimatePayments(
    new Map([
      ["a", -700],
      ["b", 400],
      ["c", 300],
    ]),
    [{ from: "a", to: "b", amount: 500, origin: "2025-01-01" }],
  );
  assert.deepEqual(transfers.map(outstanding), [0, 300]);
});

test("direct settlement offsets only reciprocal shares and limits guests to their pairs", () => {
  const e = (
    id: string,
    payer: string,
    shares: Record<string, number>,
  ): Expense => ({
    id,
    title: id,
    payer,
    shares,
    kind: "FOOD",
    date: "2026-12-01",
    amount: Object.values(shares).reduce((a, b) => a + b, 0),
  });
  const expenses = [
    e("first", "b", { a: 50001, b: 100, c: 5 }),
    e("second", "a", { b: 20000 }),
    e("third", "c", { b: 30006 }),
    e("solo", "b", { b: 900 }),
  ];
  const direct = directSettlements(expenses);
  assert.deepEqual(
    direct.map(({ from, to, amount }) => [from, to, amount]),
    [
      ["a", "b", 30001],
      ["b", "c", 30001],
    ],
  );
  assert.deepEqual(
    direct[1].lines.map((l) => l.amount),
    [-5, 30006],
  );
  assert.equal(plan(balances(expenses)).length, 1);
  assert.deepEqual(directSettlements(expenses, "a"), [direct[0]]);
  assert.deepEqual(directSettlements(expenses, "c"), [direct[1]]);
  assert.deepEqual(
    directSettlements([...expenses, e("even", "a", { b: 30001 })]),
    [direct[1]],
  );
  assert.deepEqual(directSettlements([]), []);
});

import { openingDate } from "../../src/domain/settlements.ts";
test("India monthly settlement schedule clamps and never postpones an opened window", () => {
  assert.equal(openingDate("2028-02-01", 31), "2028-02-29");
  assert.equal(openingDate("2025-02-01", null), "2025-02-28");
  assert.equal(openingDate("2026-04-01", 7), "2026-04-07");
  assert.equal(openingDate("2026-04-01", 30, "2026-04-03"), "2026-04-03");
});
