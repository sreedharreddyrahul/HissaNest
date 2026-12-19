import type { Expense, Transfer } from "./ledger.ts";

// One confirmation covers all recipients for the same debtor in a month.
export function settlementGroups(payments: Transfer[]) {
  const groups = new Map<string, Transfer[]>();
  for (const payment of payments) {
    const group = groups.get(payment.from) ?? [];
    group.push(payment);
    groups.set(payment.from, group);
  }
  return [...groups.values()].map((rows) => ({
    from: rows[0].from,
    settledAt: rows[0].settledAt,
    paid: rows[0].paid,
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
