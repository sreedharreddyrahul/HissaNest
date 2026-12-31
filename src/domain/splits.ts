import type { Split } from "../contracts/split.ts";
import { equal } from "./ledger.ts";

type Allocation = { shares: Record<string, number>; error?: string };
const invalid = (error: string): Allocation => ({ shares: {}, error });
export function unequal(amount: number, shares: Record<string, number>) {
  const expected = equal(amount, Object.keys(shares));
  return Object.keys(shares).some((id) => expected[id] !== shares[id]);
}

// Only the final paise are persisted. Ties use the same ID order as equal splits.
export function allocate(
  amount: number,
  ids: string[],
  split?: Split,
): Allocation {
  if (!ids.length || new Set(ids).size !== ids.length)
    return invalid("Choose at least one person and include each person once.");
  if (
    !Number.isSafeInteger(amount) ||
    amount < ids.length ||
    amount > 100000000
  )
    return invalid("Enter a valid total with at least one paisa per person.");
  if (!split) return { shares: equal(amount, ids) };
  const { mode, values } = split;
  const entries = Object.entries(values);
  if (
    entries.some(
      ([id, n]) =>
        !ids.includes(id) ||
        !Number.isSafeInteger(n) ||
        n <= 0 ||
        n > 100000000,
    )
  )
    return invalid("Use positive values for selected people only.");
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  const auto = ids.filter((id) => !Object.hasOwn(values, id));
  if (mode !== "shares") {
    const limit = mode === "amount" ? amount : 10000;
    if (total > limit || (!auto.length && total !== limit))
      return invalid(
        mode === "amount"
          ? "Amounts must match the expense total. Clear a field to share the remainder."
          : "Percentages must total 100%. Clear a field to share the remainder.",
      );
    if (total === limit && auto.length)
      return invalid("Leave a positive share for everyone included.");
    if (mode === "amount") {
      if (amount - total < auto.length)
        return invalid("Leave at least one paisa for each automatic share.");
      return {
        shares: {
          ...values,
          ...(auto.length ? equal(amount - total, auto) : {}),
        },
      };
    }
  }
  // Keep fractional percentages of the remainder exact until the final allocation.
  const weights = ids.map((id) =>
    mode === "shares"
      ? (values[id] ?? 1)
      : Object.hasOwn(values, id)
        ? values[id] * Math.max(1, auto.length)
        : 10000 - total,
  );
  const denominator = BigInt(weights.reduce((sum, n) => sum + n, 0));
  const rows = ids.map((id, i) => {
    const numerator = BigInt(amount) * BigInt(weights[i]);
    return {
      id,
      paise: Number(numerator / denominator),
      remainder: numerator % denominator,
    };
  });
  const spare = amount - rows.reduce((sum, r) => sum + r.paise, 0);
  rows.sort(
    (a, b) => Number(b.remainder - a.remainder) || (a.id < b.id ? -1 : 1),
  );
  const shares = Object.fromEntries(
    rows.map((r, i) => [r.id, r.paise + Number(i < spare)]),
  );
  if (Object.values(shares).some((n) => n < 1))
    return invalid("Each person must receive at least one paisa.");
  return { shares };
}
