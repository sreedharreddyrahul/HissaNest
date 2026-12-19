import test from "node:test";
import assert from "node:assert/strict";
import {
  flatSpending,
  previousMonth,
  spendingTrend,
  spendGroups,
} from "../../src/domain/trends.ts";
import { equal, type Expense } from "../../src/domain/ledger.ts";

const expense = (
  date: string,
  amount: number,
  kind: Expense["kind"] = "FOOD",
  payer = "a",
): Expense => ({
  date,
  amount,
  kind,
  payer,
  id: date,
  title: kind,
  shares: equal(amount, ["a", "b"]),
});
test("forecast uses previous daily variable spending and outstanding fixed bills in paise", () => {
  const prior = [
    expense("2024-02-10", 29001),
    expense("2024-02-25", 95000, "RENT"),
    expense("2024-02-03", 5000, "WIFI"),
  ];
  const current = [
    expense("2024-03-01", 97000, "RENT"),
    expense("2024-03-11", 10001),
  ];
  const t = spendingTrend("2024-03", "2024-03-11", current, prior);
  assert.equal(t.priorDays, 29);
  assert.equal(t.bills, 5000);
  assert.equal(t.expectedVariable, 20001);
  assert.equal(t.forecast, 132002);
  assert.equal(t.actual[10], 97000);
  assert.equal(t.previous[29], 129001);
});
test("forecast only appears during an unfinished current month with a baseline", () => {
  assert.equal(previousMonth("2026-01"), "2025-12");
  const prior = [expense("2025-12-15", 3100)];
  for (const date of ["2025-12-31", "2026-01-31", "2026-02-01"])
    assert.equal(spendingTrend("2026-01", date, [], prior).forecast, null);
  assert.equal(spendingTrend("2026-01", "2026-01-09", [], []).forecast, null);
});
test("all breakdowns reconcile to the full bill including odd paise", () => {
  const list = [
    expense("2026-05-03", 501),
    expense("2026-05-05", 700, "GAMES", "b"),
  ];
  for (const metric of ["paid", "share", "category"] as const)
    assert.equal(
      spendGroups(list, metric).reduce((s, g) => s + g.amount, 0),
      1201,
    );
  assert.equal(spendGroups(list, "paid")[0].key, "b");
  assert.equal(spendGroups(list, "share")[0].amount, 601);
});
test("first month fallback excludes rent and unavailable history", () => {
  const current = [
    expense("2026-01-01", 61000, "RENT"),
    expense("2026-01-03", 7000),
  ];
  const estimate = (day: string, prior: Expense[] | null) =>
    spendingTrend("2026-01", "2026-01-" + day, current, prior).forecast;
  assert.equal(estimate("06", []), null);
  assert.equal(estimate("07", []), 92000);
  assert.equal(estimate("07", null), null);
});

test("flat spending counts the entire shared bill once and excludes single-person purchases", () => {
  const bill = expense("2026-12-01", 10001);
  const personal = {
    ...expense("2026-12-02", 7900),
    shares: { a: 7900, b: 0 },
  };
  const solo = { ...expense("2026-12-03", 200), shares: { b: 200 } };
  const others = {
    ...expense("2026-12-04", 501, "FOOD", "b"),
    shares: { b: 251, c: 250 },
  };
  const group = {
    ...expense("2026-12-05", 303),
    shares: { a: 101, b: 101, c: 101 },
  };
  assert.deepEqual(flatSpending([bill, personal, solo, others, group]), {
    total: 10805,
    shared: [bill, others, group],
  });
  assert.equal(flatSpending([personal, solo]).total, 0);
  assert.equal(flatSpending([]).total, 0);
});
