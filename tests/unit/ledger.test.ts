import assert from "node:assert/strict";
import test from "node:test";
import { balances, equal, plan } from "../../src/domain/ledger.ts";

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
