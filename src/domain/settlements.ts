import type { View } from "../contracts/nest.ts";
import { lastDay, plan, type Expense, type Transfer } from "./ledger.ts";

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

export function openingDate(
  month: string,
  day: number | null,
  opened?: string | null,
) {
  if (opened) return opened;
  const last = lastDay(month);
  return day === null
    ? last
    : month.slice(0, 8) +
        String(Math.min(day, Number(last.slice(-2)))).padStart(2, "0");
}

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

// Expense shares only. Never use these pairs as payment instructions.
export function directSettlements(expenses: Expense[], viewer?: string) {
  type Pair = {
    from: string;
    to: string;
    amount: number;
    lines: { expense: Expense; amount: number }[];
  };
  const pairs = new Map<string, Pair>();
  for (const expense of expenses) {
    const { payer } = expense;
    for (const [member, share] of Object.entries(expense.shares)) {
      if (
        member === payer ||
        share <= 0 ||
        (viewer && viewer !== payer && viewer !== member)
      )
        continue;
      const [from, to] = member < payer ? [member, payer] : [payer, member];
      const key = JSON.stringify([from, to]);
      const pair: Pair = pairs.get(key) ?? { from, to, amount: 0, lines: [] };
      const amount = member === from ? share : -share;
      pair.amount += amount;
      pair.lines.push({ expense, amount });
      pairs.set(key, pair);
    }
  }
  return [...pairs.values()]
    .filter((pair) => pair.amount !== 0)
    .map((pair) =>
      pair.amount > 0
        ? pair
        : {
            from: pair.to,
            to: pair.from,
            amount: -pair.amount,
            lines: pair.lines.map(({ expense, amount }) => ({
              expense,
              amount: -amount,
            })),
          },
    );
}
