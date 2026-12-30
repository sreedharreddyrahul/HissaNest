export const categories = {
  WATER: "Water",
  PIPED_GAS: "Piped gas",
  CUSTOM_BILL: "Custom bill",
  RENT: "Rent",
  ELECTRICITY: "Electricity",
  WIFI: "Wi-Fi",
  MAID: "Maid",
  COOK: "Cook",
  STAFF_SALARY: "Staff salary",
  FOOD: "Food",
  GROCERIES: "Groceries",
  QUICK_COMMERCE: "Quick commerce",
  E_COMMERCE: "E-commerce",
  TRAVEL: "Travel",
  PUBLIC_TRANSPORT: "Public transport",
  GAMES: "Games",
  ENTERTAINMENT: "Entertainment",
  SUBSCRIPTIONS: "Subscriptions",
  REPAIRS: "Repairs",
  SOCIETY_MAINTENANCE: "Society maintenance",
  OTHER: "Other",
};
export type Kind = keyof typeof categories;
export function staffKind(kind: Kind) {
  return kind === "COOK" || kind === "MAID" || kind === "STAFF_SALARY";
}
export function fixed(kind: Kind) {
  return [
    "WATER",
    "PIPED_GAS",
    "CUSTOM_BILL",
    "RENT",
    "ELECTRICITY",
    "WIFI",
    "MAID",
    "COOK",
    "STAFF_SALARY",
    "SOCIETY_MAINTENANCE",
  ].includes(kind);
}
export type Merchant = {
  id: string | null;
  name: string;
  iconKey: string | null;
};
export type Expense = {
  merchant?: Merchant | null;
  id: string;
  title: string;
  kind: Kind;
  date: string;
  amount: number;
  payer: string;
  shares: Record<string, number>;
};
export type Transfer = {
  from: string;
  to: string;
  amount: number;
  paid: boolean;
  estimatedCredit?: number;
  receipts?: import("../contracts/nest.ts").View["transfers"][number]["receipts"];
  settledAt?: string | null;
};
export type Ledger = {
  expenses: Expense[];
  transfers: Transfer[];
  locked: boolean;
};
export function equal(amount: number, ids: string[]) {
  const sorted = [...ids].sort();
  return Object.fromEntries(
    sorted.map((id, i) => [
      id,
      Math.floor(amount / ids.length) + Number(i < amount % ids.length),
    ]),
  ) as Record<string, number>;
}
export function balances(expenses: Expense[]) {
  const net = new Map<string, number>();
  for (const e of expenses) {
    net.set(e.payer, (net.get(e.payer) ?? 0) + e.amount);
    for (const [id, n] of Object.entries(e.shares))
      net.set(id, (net.get(id) ?? 0) - n);
  }
  return net;
}
export function plan(net: Map<string, number>): Transfer[] {
  const side = (sign: number) =>
    [...net]
      .filter(([, n]) => n * sign > 0)
      .map(([id, n]) => ({ id, n: n * sign }))
      .sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
  const debt = side(-1),
    credit = side(1),
    out: Transfer[] = [];
  let i = 0,
    j = 0;
  while (i < debt.length && j < credit.length) {
    const a = debt[i],
      b = credit[j],
      amount = Math.min(a.n, b.n);
    out.push({ from: a.id, to: b.id, amount, paid: false });
    a.n -= amount;
    b.n -= amount;
    if (!a.n) i++;
    if (!b.n) j++;
  }
  if (i !== debt.length || j !== credit.length) throw Error("Unbalanced month");
  return out;
}
export function lastDay(month: string) {
  const d = new Date(month.slice(0, 7) + "-01T00:00Z");
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
}
export function indiaToday() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
}
