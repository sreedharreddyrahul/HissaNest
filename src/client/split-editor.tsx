import { useState } from "react";
import type { Split } from "../contracts/split.ts";
import { allocate, unequal } from "../domain/splits.ts";
import type { Expense } from "../domain/ledger.ts";
import { money } from "./money.ts";
import { Avatar } from "./ui.tsx";

const labels = {
  equal: "Equal",
  shares: "Shares",
  percentage: "Percent",
  amount: "Amount",
};
type Mode = keyof typeof labels;
type Member = { id: string; name: string };
export function useSplit(amount: number, ids: string[], initial?: Expense) {
  const custom = initial && unequal(initial.amount, initial.shares);
  const [mode, change] = useState<Mode>(custom ? "amount" : "equal");
  const [draft, set] = useState<Record<Mode, Record<string, string>>>(() => ({
    equal: {},
    shares: {},
    percentage: {},
    amount: custom
      ? Object.fromEntries(
          Object.entries(initial.shares).map(([id, n]) => [
            id,
            (n / 100).toFixed(2),
          ]),
        )
      : {},
  }));
  const fields = draft[mode];
  const values: Record<string, number> = {};
  let inputError = "";
  for (const id of ids) {
    const raw = fields[id]?.trim();
    if (!raw) continue;
    if (
      mode === "shares"
        ? !/^\d+$/.test(raw)
        : !/^\d*\.?\d{0,2}$/.test(raw) || raw === "."
    ) {
      inputError =
        mode === "shares"
          ? "Enter whole share counts."
          : "Use up to two decimal places.";
      continue;
    }
    values[id] = Math.round(Number(raw) * (mode === "shares" ? 1 : 100));
  }
  const split: Split = mode === "equal" ? undefined : { mode, values };
  const result = allocate(amount, ids, split);
  const error = inputError || result.error;
  return {
    mode,
    change,
    fields,
    split,
    shares: result.shares,
    error,
    amount,
    ids,
    edit: (id: string, value: string) =>
      set({ ...draft, [mode]: { ...fields, [id]: value } }),
    reset: () => set({ ...draft, [mode]: {} }),
  };
}
export function SplitEditor({
  model,
  members,
  me,
  toggle,
}: {
  model: ReturnType<typeof useSplit>;
  members: Member[];
  me: string;
  toggle?: (id: string, include: boolean) => void;
}) {
  const { mode, change, fields, ids, amount, shares, error, split } = model;
  const manual = mode !== "equal";
  const count = Object.keys(split?.values ?? {}).length;
  const auto = ids.length - count;
  const sum = Object.values(split?.values ?? {}).reduce((s, n) => s + n, 0);
  const remaining = mode === "percentage" ? 10000 - sum : amount - sum;
  const unit = mode === "amount" ? "₹" : mode === "percentage" ? "%" : "×";
  return (
    <div className="split-editor grid gap-2 min-w-0">
      <div className="split-method" role="group" aria-label="Split method">
        {(Object.keys(labels) as Mode[]).map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === mode}
            onClick={() => change(key)}
          >
            {labels[key]}
          </button>
        ))}
      </div>
      {manual && (
        <div className="flex gap-2 items-center justify-between text-muted text-[13px]">
          <span>
            {mode === "shares"
              ? "Each person starts with 1 share. Enter 2 for double."
              : "Leave fields blank to split the rest equally."}
          </span>
          <button
            className="text-brand shrink-0"
            type="button"
            onClick={model.reset}
          >
            Reset
          </button>
        </div>
      )}
      <div className="split-members">
        {members.map(({ id, name }) => {
          const included = ids.includes(id),
            label = name + (id === me ? " (you)" : "");
          return (
            <div className="participant" key={id}>
              <label className="split-person">
                {toggle && (
                  <input
                    type="checkbox"
                    aria-label={label}
                    checked={included}
                    onChange={(e) => toggle(id, e.target.checked)}
                  />
                )}
                {!manual && <Avatar small name={name} />}
                <span>{label}</span>
              </label>
              {manual && (
                <div className="split-value">
                  <span aria-hidden="true">{unit}</span>
                  <input
                    inputMode={mode === "shares" ? "numeric" : "decimal"}
                    aria-label={labels[mode] + " for " + label}
                    placeholder={mode === "shares" ? "1" : "Auto"}
                    maxLength={10}
                    value={included ? (fields[id] ?? "") : ""}
                    onChange={(e) => {
                      if (!included) toggle?.(id, true);
                      model.edit(id, e.target.value);
                    }}
                  />
                </div>
              )}
              {mode === "amount" && included && fields[id] ? (
                <button
                  type="button"
                  className="text-brand text-[13px] min-h-10"
                  aria-label={"Auto-adjust amount for " + label}
                  onClick={() => model.edit(id, "")}
                >
                  Clear
                </button>
              ) : (
                <b>{included && !error ? money(shares[id]) : "—"}</b>
              )}
            </div>
          );
        })}
      </div>
      <div role="status" className="text-[13px] text-muted empty:hidden">
        {ids.length > 0 &&
          amount > 0 &&
          (error ? (
            <span className="text-red-700">{error}</span>
          ) : (
            manual &&
            (mode === "shares"
              ? sum +
                auto +
                (sum + auto === 1 ? " share in total" : " shares in total")
              : auto
                ? (mode === "percentage"
                    ? Number((remaining / 100).toFixed(2)) + "%"
                    : money(remaining)) +
                  (auto === 1
                    ? " assigned automatically"
                    : " shared automatically among " + auto)
                : "Fully allocated")
          ))}
      </div>
    </div>
  );
}
