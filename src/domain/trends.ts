import { categories, fixed, lastDay, type Expense } from "./ledger.ts";

export function sharedBill(e: Pick<Expense, "shares">) {
  return Object.values(e.shares).filter((amount) => amount > 0).length >= 2;
}

// Count a bill once across the whole Nest, regardless of who paid it.
export function nestSpending(expenses: Expense[]) {
  const shared = expenses.filter(sharedBill);
  return { shared, total: shared.reduce((sum, e) => sum + e.amount, 0) };
}

export type SpendingScope = "Nest" | "Personal";
export type ProjectionExpense = Expense & { billAmount?: number };

// Keep the original bill total for payer details while projecting just my share.
export function projectionExpenses(
  expenses: Expense[],
  scope: SpendingScope,
  me: string,
): ProjectionExpense[] {
  if (scope === "Nest") return nestSpending(expenses).shared;
  return expenses.flatMap((e) => {
    const amount = e.shares[me] ?? 0;
    return amount > 0 ? [{ ...e, amount, billAmount: e.amount }] : [];
  });
}

export function previousMonth(month: string) {
  const date = new Date(month + "-01T00:00Z");
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 7);
}

function cumulative(expenses: Expense[], days: number) {
  const points = Array<number>(days + 1).fill(0);
  for (const e of expenses) points[Number(e.date.slice(-2))] += e.amount;
  for (let day = 1; day <= days; day++) points[day] += points[day - 1];
  return points;
}

export function spendingTrend(
  month: string,
  today: string,
  current: Expense[],
  prior: Expense[] | null,
) {
  const days = Number(lastDay(month).slice(-2));
  const priorDays = Number(lastDay(previousMonth(month)).slice(-2));
  const thisMonth = today.slice(0, 7);
  const elapsed =
    month === thisMonth
      ? Number(today.slice(-2))
      : month < thisMonth
        ? days
        : 0;
  const actual = cumulative(current, days);
  const previous = cumulative(prior ?? [], priorDays);
  const spent = actual[elapsed];
  const remaining = days - elapsed;
  // Fixed costs are counted once per recorded bill, even if the payment date moved.
  const billKey = (e: Expense) => e.merchant?.id ?? e.kind;
  const recorded = new Map<string, number>();
  for (const e of current)
    if (fixed(e.kind))
      recorded.set(billKey(e), (recorded.get(billKey(e)) ?? 0) + 1);
  let bills = 0,
    variable = 0;
  for (const e of prior ?? []) {
    if (!fixed(e.kind)) {
      variable += e.amount;
      continue;
    }
    const count = recorded.get(billKey(e)) ?? 0;
    if (count) recorded.set(billKey(e), count - 1);
    else bills += e.amount;
  }
  // A missing response must never be mistaken for an empty previous month.
  const usePace = prior?.length === 0 && elapsed >= 7;
  if (usePace)
    variable = current.reduce(
      (sum, e) => (fixed(e.kind) ? sum : sum + e.amount),
      0,
    );
  const expectedVariable = Math.round(
    (variable * remaining) / (usePace ? elapsed : priorDays),
  );
  const forecast =
    elapsed && remaining && (prior?.length || (usePace && variable))
      ? spent + bills + expectedVariable
      : null;
  return {
    actual,
    previous,
    elapsed,
    days,
    priorDays,
    spent,
    forecast,
    bills,
    expectedVariable,
    usePace,
  };
}

export type Metric = "category" | "share" | "paid";
export function spendGroups(expenses: ProjectionExpense[], metric: Metric) {
  const groups = new Map<
    string,
    { expense: ProjectionExpense; amount: number }[]
  >();
  for (const expense of expenses) {
    const entries: [string, number][] =
      metric === "share"
        ? Object.entries(expense.shares)
        : [
            [
              metric === "paid" ? expense.payer : categories[expense.kind],
              expense.amount,
            ],
          ];
    for (const [key, amount] of entries) {
      if (!amount) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push({ expense, amount });
    }
  }
  return [...groups]
    .map(([key, rows]) => ({
      key,
      rows,
      amount: rows.reduce((a, r) => a + r.amount, 0),
    }))
    .sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key));
}
