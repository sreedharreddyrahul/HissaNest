import type { Expense } from "./ledger.ts";
import type { SpendingScope } from "./trends.ts";
import { sharedBill } from "./trends.ts";

export function budgetStatus(spent: number, limit: number) {
  if (spent > limit) return "Over budget";
  if (spent === limit) return "Limit reached";
  return spent * 5 >= limit * 4 ? "Near limit" : "On track";
}

type Bill = Pick<Expense, "amount" | "shares">;
export function budgetImpact(
  scope: SpendingScope,
  me: string,
  spent: number,
  bill: Bill,
  original?: Bill,
) {
  const cost = (e: Bill) =>
    scope === "Personal" ? (e.shares[me] ?? 0) : sharedBill(e) ? e.amount : 0;
  return spent + cost(bill) - (original ? cost(original) : 0);
}
