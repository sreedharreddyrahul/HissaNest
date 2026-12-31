import { useState } from "react";
import type { Split } from "../contracts/split.ts";
import { allocate, unequal } from "../domain/splits.ts";
import type { Expense } from "../domain/ledger.ts";
import { money } from "./money.ts";
import { Avatar } from "./ui.tsx";
import {
  Equal,
  ChartPie,
  Percent,
  IndianRupee,
  RotateCcw,
  X,
  CircleAlert,
} from "lucide-react";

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
type Model = ReturnType<typeof useSplit>;
const icons = {
  equal: Equal,
  shares: ChartPie,
  percentage: Percent,
  amount: IndianRupee,
};

function SplitSummary({ model, me }: { model: Model; me: string }) {
  const { amount, shares, ids, error } = model;
  if (!amount || !ids.length) return null;
  if (error)
    return (
      <div
        role="alert"
        className="flex gap-2 items-center text-negative text-[13px]"
      >
        <CircleAlert size={16} className="shrink-0" />
        {error}
      </div>
    );
  const mine = shares[me] ?? 0;
  return (
    <div className="allocation-summary" role="status">
      <div>
        <span>Your share</span>
        <strong>{money(mine)}</strong>
      </div>
      <div className="text-right">
        <span>Others’ share</span>
        <strong>{money(amount - mine)}</strong>
      </div>
      <svg
        aria-hidden="true"
        width="100%"
        height="6"
        className="col-span-2 rounded-full bg-comparison/35"
      >
        <rect
          width={(100 * mine) / amount + "%"}
          height="6"
          fill="currentColor"
        />
      </svg>
    </div>
  );
}

function Person({ member, me }: { member: Member; me: string }) {
  return (
    <span className="min-w-0 wrap-anywhere">
      {member.name}
      {member.id === me && (
        <span className="text-muted font-normal"> (you)</span>
      )}
    </span>
  );
}

export function SplitEditor({
  model,
  members,
  me,
  toggle,
  selectAll,
}: {
  model: Model;
  members: Member[];
  me: string;
  toggle?: (id: string, include: boolean) => void;
  selectAll?: (ids: string[]) => void;
}) {
  const [query, search] = useState("");
  const { mode, change, fields, ids, amount, shares, error } = model;
  const manual = mode !== "equal",
    exact = mode === "amount";
  const all = members.length === ids.length;
  const filtered =
    members.length > 6
      ? members.filter((m) =>
          m.name.toLowerCase().includes(query.trim().toLowerCase()),
        )
      : members;
  const reset = ids.some((id) => fields[id]);
  const autoCount = ids.filter((id) => !fields[id]).length;
  const remaining =
    10000 -
    Object.values(model.split?.values ?? {}).reduce((sum, n) => sum + n, 0);
  const autoPercent =
    autoCount && !error
      ? String(Number((remaining / autoCount / 100).toFixed(2)))
      : "Auto";
  return (
    <div role="group" className="split-editor" aria-label="Expense split">
      <div className="flex items-center gap-2">
        <strong className="text-[15px]">Split with</strong>
        <span className="text-brand bg-brand-soft rounded-full px-2 py-1 text-caption font-medium">
          {toggle
            ? ids.length + " of " + members.length
            : ids.length + (ids.length === 1 ? " resident" : " residents")}
        </span>
        {selectAll && (
          <button
            type="button"
            className="split-link ml-auto"
            onClick={() => selectAll(all ? [] : members.map((m) => m.id))}
          >
            {all ? "Clear all" : "Select all"}
          </button>
        )}
      </div>
      <div className="split-method" role="group" aria-label="Split method">
        {(Object.keys(labels) as Mode[]).map((key) => {
          const Icon = icons[key];
          return (
            <button
              type="button"
              key={key}
              aria-pressed={key === mode}
              onClick={() => change(key)}
            >
              <Icon aria-hidden="true" size={17} />
              {labels[key]}
            </button>
          );
        })}
      </div>
      {manual && (
        <div className="flex gap-2 items-center justify-between text-muted text-caption">
          <span>
            {mode === "shares"
              ? "2 shares cost twice as much as 1."
              : "Blank fields split the remainder equally."}
          </span>
          <button
            className="split-link shrink-0 gap-1"
            type="button"
            disabled={!reset}
            onClick={model.reset}
          >
            <RotateCcw size={13} aria-hidden="true" />
            Reset
          </button>
        </div>
      )}
      {members.length > 6 && (
        <input
          type="search"
          aria-label="Search people"
          placeholder="Search people"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <div className="allocation-list">
        {!filtered.length && members.length > 0 && (
          <span className="text-muted text-body">
            No matches. Try another name.
          </span>
        )}
        {filtered.map((member) => {
          const { id, name } = member;
          const included = ids.includes(id),
            label = name + (id === me ? " (you)" : "");
          const entered = included && !!fields[id],
            automatic = included && !entered && manual && mode !== "shares";
          const allocated = included && !error ? money(shares[id]) : "—";
          return (
            <div className="allocation-row" data-included={included} key={id}>
              <label className="allocation-person">
                {toggle && (
                  <input
                    type="checkbox"
                    aria-label={label}
                    checked={included}
                    onChange={(e) => toggle(id, e.target.checked)}
                  />
                )}
                {(!manual || !toggle) && <Avatar small name={name} />}
                <Person member={member} me={me} />
              </label>
              {manual && (
                <div
                  className="allocation-field"
                  data-exact={exact}
                  data-auto={automatic}
                >
                  {exact && <span aria-hidden="true">₹</span>}
                  <input
                    inputMode={mode === "shares" ? "numeric" : "decimal"}
                    aria-label={labels[mode] + " for " + label}
                    aria-description={
                      automatic
                        ? "Automatically adjusted. Enter a value to override."
                        : undefined
                    }
                    placeholder={
                      !included
                        ? "—"
                        : mode === "shares"
                          ? "1"
                          : exact
                            ? !error
                              ? (shares[id] / 100).toFixed(2)
                              : "—"
                            : autoPercent
                    }
                    maxLength={10}
                    value={included ? (fields[id] ?? "") : ""}
                    onChange={(e) => {
                      if (!included) toggle?.(id, true);
                      model.edit(id, e.target.value);
                    }}
                  />
                  {!exact && (
                    <span aria-hidden="true">
                      {mode === "shares" ? "×" : "%"}
                    </span>
                  )}
                  {exact &&
                    (entered ? (
                      <button
                        type="button"
                        aria-label={"Auto-adjust amount for " + label}
                        title="Clear amount and adjust automatically"
                        onClick={() => model.edit(id, "")}
                      >
                        <X size={15} />
                      </button>
                    ) : (
                      <span className="auto-tag">
                        {automatic ? "Auto" : ""}
                      </span>
                    ))}
                </div>
              )}
              {!exact && (
                <strong className="allocation-cost">{allocated}</strong>
              )}
            </div>
          );
        })}
      </div>
      {!toggle && (
        <span className="text-muted text-caption">
          Includes residents marked away. Guests are excluded.
        </span>
      )}
      <SplitSummary model={model} me={me} />
    </div>
  );
}

export function SplitReview({
  model,
  me,
  members,
}: {
  model: Model;
  me: string;
  members: Member[];
}) {
  const { mode, amount, shares } = model;
  return (
    <div className="grid gap-3 mt-3">
      <SplitSummary model={model} me={me} />
      <div className="flex justify-between gap-2 items-center">
        <strong className="text-body">Breakdown</strong>
        <span className="text-caption text-muted">
          {
            {
              equal: "Equal split",
              shares: "By shares",
              percentage: "By percentage",
              amount: "By amount",
            }[mode]
          }{" "}
          · {members.length} {members.length === 1 ? "person" : "people"}
        </span>
      </div>
      <div className="allocation-list">
        {members.map((member) => {
          const { id, name } = member;
          const value = shares[id];
          const count = model.split?.values[id] ?? 1;
          return (
            <div key={id} className="allocation-row">
              <Avatar name={name} small />
              <Person me={me} member={member} />
              <span className="ml-auto text-right text-muted text-caption wrap-anywhere">
                {mode === "shares"
                  ? count + (count === 1 ? " share" : " shares")
                  : Number(((value * 100) / amount).toFixed(2)) + "%"}
              </span>
              <strong className="allocation-cost review-cost">
                {money(value)}
              </strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}
