import type { Staff } from "../contracts/staff.ts";
import { lastDay, indiaToday } from "./ledger.ts";
export const methods = ["UPI", "Cash", "Bank transfer"] as const;
export const marks = ["Present", "Leave", "Absent", "Weekly off"] as const;
export const period = (date: string) => date.slice(0, 7) + "-01";
export function statement(person: Staff, month: string, today = indiaToday()) {
  const last = lastDay(month);
  const employed = person.start <= last && (!person.end || person.end >= month);
  const rate =
    person.salaries.find((r) => r.adjustment && r.month === month) ??
    person.salaries.find((r) => !r.adjustment && r.month <= month);
  const salary = employed ? (rate?.amount ?? 0) : 0;
  const paid = person.payments
    .filter((p) => p.period === month)
    .reduce((s, p) => s + p.amount, 0);
  const due = [
    month.slice(0, 8) + String(person.profile.due).padStart(2, "0"),
    last,
  ].sort()[0];
  const deadline = due < person.start ? person.start : due;
  const pending = salary - paid;
  const status = !employed
    ? "Outside period"
    : !pending
      ? "Paid"
      : deadline < today
        ? "Overdue"
        : paid
          ? "Partially paid"
          : deadline === today
            ? "Due"
            : "Upcoming";
  return { employed, salary, paid, pending, deadline, status };
}
