import test from "node:test";
import assert from "node:assert/strict";
import { allocate } from "../../src/domain/splits.ts";
test("preserve pinned money, distribute percentage and weight remainders deterministically", () => {
  const ids = ["c", "b", "a"];
  assert.deepEqual(allocate(100, ids).shares, { a: 34, b: 33, c: 33 });
  assert.deepEqual(
    allocate(10001, ids, { mode: "amount", values: { a: 4000 } }).shares,
    { a: 4000, b: 3001, c: 3000 },
  );
  for (const split of [
    { mode: "shares", values: { a: 2 } },
    { mode: "percentage", values: { a: 5000 } },
  ] as const)
    assert.deepEqual(allocate(10001, ids, split).shares, {
      a: 5001,
      b: 2500,
      c: 2500,
    });
  assert.deepEqual(
    allocate(101, ids, {
      mode: "percentage",
      values: { a: 3333, b: 3333, c: 3334 },
    }).shares,
    { a: 34, b: 33, c: 34 },
  );
  assert.deepEqual(
    allocate(100, ids, { mode: "amount", values: { a: 1, b: 1, c: 98 } })
      .shares,
    { a: 1, b: 1, c: 98 },
  );
});
test("reject invalid totals, zero shares and outsiders", () => {
  for (const values of [
    { a: 0 },
    { d: 1 },
    { a: 99 },
    { a: 101 },
    { a: 2, b: 2, c: 2 },
    { a: 1.5 },
  ] as Record<string, number>[])
    assert.ok(allocate(100, ["a", "b", "c"], { mode: "amount", values }).error);
  assert.ok(
    allocate(500, ["a", "b"], { mode: "percentage", values: { a: 10001 } })
      .error,
  );
  assert.ok(
    allocate(500, ["a", "b"], { mode: "percentage", values: { a: 1, b: 1 } })
      .error,
  );
  assert.ok(
    allocate(3, ["a", "b"], { mode: "shares", values: { a: 100 } }).error,
  );
});
