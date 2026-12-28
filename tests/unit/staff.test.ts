import test from "node:test";
import assert from "node:assert/strict";
import { statement } from "../../src/domain/staff.ts";
import type { Staff } from "../../src/contracts/staff.ts";

const staff: Staff = {
  id: "staff",
  version: 1,
  photo: null,
  start: "2026-01-15",
  end: "2026-04-20",
  profile: {
    name: "Test",
    phone: "",
    roles: ["Cooking", "Cleaning"],
    notes: "",
    hours: "",
    days: [0, 1],
    method: "Cash",
    due: 31,
  },
  attendance: { "2026-02-04": "Absent" },
  salaries: [
    { month: "2026-04-01", amount: 420000, adjustment: true },
    { month: "2026-03-01", amount: 850000, adjustment: false },
    { month: "2026-01-01", amount: 400000, adjustment: true },
    { month: "2026-01-01", amount: 800000, adjustment: false },
  ],
  payments: [
    {
      period: "2026-02-01",
      date: "2026-03-02",
      expense: "bill",
      amount: 350000,
      payer: "A",
      method: "Cash",
    },
  ],
};
test("Staff pay uses one salary for all roles and only the effective revision or one-month adjustment", () => {
  const totals = [
    "2025-12",
    "2026-01",
    "2026-02",
    "2026-03",
    "2026-04",
    "2026-05",
  ].map((m) => statement(staff, m + "-01").salary);
  assert.deepEqual(totals, [0, 400000, 800000, 850000, 420000, 0]);
});
test("Short months clamp due dates and late payments credit the salary period once", () => {
  const feb = statement(staff, "2026-02-01", "2026-03-03");
  assert.equal(feb.deadline, "2026-02-28");
  assert.equal(feb.pending, 450000);
  assert.equal(feb.status, "Overdue");
  assert.equal(statement(staff, "2026-03-01", "2026-03-31").status, "Due");
  assert.equal(statement(staff, "2026-03-01", "2026-03-03").paid, 0);
});
