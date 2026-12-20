import type { View } from "../contracts/nest.ts";
import { plan, type Expense, type Transfer } from "./ledger.ts";

export function outstanding(t: Transfer) {
  return t.paid
    ? 0
    : t.amount -
        (t.estimatedCredit ?? 0) -
        (t.receipts ?? []).reduce((s, r) => s + r.amount, 0);
}
export function settlementGroups(payments: Transfer[]) {
  const groups = new Map<string, Transfer[]>();
  for (const payment of payments) {
    const group = groups.get(payment.from) ?? [];
    group.push(payment);
    groups.set(payment.from, group);
  }
  return [...groups.values()].map((rows) => ({
    from: rows[0].from,
    paid: rows.every((t) => t.paid),
    pending: rows.reduce((s, t) => s + outstanding(t), 0),
    cleared: new Set(
      rows.flatMap((t) => t.receipts?.flatMap((r) => r.expenses) ?? []),
    ),
    recipients: rows,
    total: rows.reduce((sum, t) => sum + t.amount, 0),
  }));
}

export function splitBreakdown(expenses: Expense[], member: string) {
  return expenses.flatMap((expense) => {
    const share = expense.shares[member] ?? 0;
    const advance = expense.payer === member ? expense.amount : 0;
    return share === advance
      ? []
      : [{ expense, share, advance, due: share - advance }];
  });
}

// Only finalized payments have receipts. Open plans can change before month end.
export function estimatePayments(
  net: Map<string, number>,
  credits: View["credits"] = [],
): Transfer[] {
  return plan(net).map((t) => {
    const credit = credits.reduce(
      (sum, c) => sum + (c.from === t.from && c.to === t.to ? c.amount : 0),
      0,
    );
    return {
      ...t,
      estimatedCredit: Math.min(credit, t.amount),
      paid: credit >= t.amount,
    };
  });
}

export function shareStatus(
  group: ReturnType<typeof settlementGroups>[number] | undefined,
  id: string,
) {
  if (!group) return "Covered";
  return group.paid || group.cleared.has(id) ? "Paid" : "Unmarked";
}
