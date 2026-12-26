import test from "node:test";
import assert from "node:assert/strict";
import { budgetStatus, budgetImpact } from "../../src/domain/budgets.ts";
import { equal } from "../../src/domain/ledger.ts";

test("budget thresholds use paise before rounding", () => {
  assert.deepEqual(
    [7999, 8000, 9999, 10000, 10001].map((n) => budgetStatus(n, 10000)),
    ["On track", "Near limit", "Near limit", "Limit reached", "Over budget"],
  );
});
test("budget previews replace edits and count only positive shares", () => {
  const shared = { amount: 101, shares: equal(101, ["a", "b"]) };
  const personal = { amount: 200, shares: { a: 200, b: 0 } };
  assert.equal(budgetImpact("Nest", "a", 101, personal, shared), 0);
  assert.equal(budgetImpact("Personal", "a", 51, personal, shared), 200);
  assert.equal(budgetImpact("Personal", "b", 0, shared), 50);
  assert.equal(budgetImpact("Nest", "c", 0, shared), 101);
  assert.equal(budgetImpact("Personal", "c", 0, shared), 0);
});
