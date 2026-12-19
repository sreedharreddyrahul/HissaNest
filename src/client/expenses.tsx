import { displayDate } from "../shared/dates.ts";
import { useState } from "react";
import { ArrowUpRight, ChevronDown, Search, Trash2, X } from "lucide-react";
import { categories, type Expense, type Kind } from "../domain/ledger.ts";
import {
  MerchantPicker,
  MerchantIcon,
  Sheet,
  tagKey,
  type Tag,
} from "./merchants.tsx";
import type { LedgerCommand } from "./api.ts";
import "./expenses.css";

const money = (n: number) =>
  "₹" +
  (n / 100).toLocaleString("en-IN", {
    minimumFractionDigits: n % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
const palette = [
  "#7454ef",
  "#24ac94",
  "#ffa453",
  "#a9b8d2",
  "#d06bb1",
  "#4482dc",
  "#9276aa",
  "#789437",
];
const views = ["All expenses", "Paid by me", "My share"] as const;
type Props = {
  expenses: Expense[];
  me: string;
  name: (id: string) => string;
  busy: boolean;
  locked: boolean;
  due: number;
  shareLabel: (expense: Expense, id: string) => string;
  paid: number;
  share: number;
  balances: () => void;
  post: (data: LedgerCommand, message: string) => Promise<boolean>;
};
export function Expenses({
  expenses,
  me,
  name,
  busy,
  locked,
  shareLabel,
  due,
  paid,
  share,
  balances,
  post,
}: Props) {
  const [view, tab] = useState<(typeof views)[number]>(views[0]),
    [query, search] = useState(""),
    [filter, setFilter] = useState<Tag>(null),
    [kind, category] = useState<Kind>(),
    [edit, setEdit] = useState<Expense>(),
    [tag, choose] = useState<Tag>(null),
    [failed, fail] = useState(false);
  const q = query.trim().toLowerCase().replace(/[₹,]/g, "");
  const mine = view === "My share";
  const visible = expenses.filter(
    (e) =>
      (!filter || tagKey(e.merchant) === tagKey(filter)) &&
      (!kind || e.kind === kind) &&
      (view !== "Paid by me" || e.payer === me) &&
      (!mine || e.shares[me]) &&
      [
        e.title,
        e.merchant?.name,
        e.amount / 100,
        categories[e.kind],
        name(e.payer),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
  );
  const days = new Map<string, Expense[]>();
  for (const e of visible) {
    if (!days.has(e.date)) days.set(e.date, []);
    days.get(e.date)!.push(e);
  }
  const subtotal = (list: Expense[]) =>
    money(list.reduce((s, e) => s + (mine ? e.shares[me] : e.amount), 0));
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const amounts = new Map<Kind, number>();
  for (const e of expenses)
    amounts.set(e.kind, (amounts.get(e.kind) ?? 0) + e.amount);
  let offset = 0;
  const breakdown = [...amounts]
    .sort((a, b) => b[1] - a[1])
    .map(([key, value], i) => {
      const start = offset,
        pct = (100 * value) / total;
      offset += pct;
      return {
        key,
        value,
        pct,
        color: palette[i % palette.length],
        stop: palette[i % palette.length] + " " + start + "% " + offset + "%",
      };
    });
  const active = q || filter || kind || view !== views[0];
  return (
    <div className="expense-view">
      <section className="expense-feed">
        <div className="feed-tools">
          <label>
            <Search size={18} />
            <input
              type="search"
              aria-label="Search expenses"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Search expenses or merchants"
            />
          </label>
          <MerchantPicker
            filter
            expenses={expenses}
            tag={filter}
            choose={setFilter}
          />
        </div>
        <div className="feed-tabs">
          {views.map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => tab(v)}>
              {v}
            </button>
          ))}
          <small>
            {visible.length} expense{visible.length === 1 ? "" : "s"}
          </small>
        </div>
        {active && (
          <div className="feed-filters" aria-live="polite">
            {filter && (
              <button onClick={() => setFilter(null)}>
                {filter.name} <X size={14} />
              </button>
            )}
            {kind && (
              <button onClick={() => category(undefined)}>
                {categories[kind]} <X size={14} />
              </button>
            )}
            <b>
              {mine ? "Your share" : "Total"} · {subtotal(visible)}
            </b>
          </div>
        )}
        {!visible.length && (
          <div className="empty">
            <h3>
              {active ? "No matching expenses" : "No expenses this month"}
            </h3>
            {active ? (
              <button
                className="link"
                onClick={() => {
                  search("");
                  setFilter(null);
                  category(undefined);
                  tab(views[0]);
                }}
              >
                Clear filters
              </button>
            ) : (
              <p>
                {locked
                  ? "This month is finalized."
                  : "Shared purchases will appear here."}
              </p>
            )}
          </div>
        )}
        {[...days].map(([date, list]) => (
          <div key={date}>
            <div className="feed-date">
              {displayDate(date)}
              <b>{subtotal(list)}</b>
            </div>
            {list.map((e) => {
              const own = e.payer === me,
                part = e.shares[me] ?? 0,
                lent = own && e.amount > part;
              return (
                <details key={e.id}>
                  <summary>
                    <MerchantIcon tag={e.merchant} />
                    <span>
                      {e.merchant?.name || e.title}
                      <small>
                        {e.merchant && e.title !== e.merchant.name
                          ? e.title
                          : categories[e.kind]}{" "}
                        · {name(e.payer)} paid
                      </small>
                    </span>
                    <strong>
                      {money(mine ? part : e.amount)}
                      <small className={!mine && lent ? "credit" : ""}>
                        {mine
                          ? "of " + money(e.amount)
                          : lent
                            ? "You lent " + money(e.amount - part)
                            : part
                              ? "Your share " + money(part)
                              : "Not included"}
                      </small>
                    </strong>
                    <ChevronDown size={15} />
                  </summary>
                  <div className="shares">
                    <small>
                      {categories[e.kind]} · {name(e.payer)} paid{" "}
                      {money(e.amount)} · Equal split
                    </small>
                    {Object.entries(e.shares).map(([id, value]) => (
                      <div className="bar" key={id}>
                        {shareLabel(e, id)}
                        <b>{money(value)}</b>
                      </div>
                    ))}
                    {!locked && own && (
                      <div className="bar">
                        <button
                          className="link"
                          disabled={busy}
                          onClick={() => {
                            fail(false);
                            choose(e.merchant ?? null);
                            setEdit(e);
                          }}
                        >
                          {e.merchant ? "Change merchant" : "Add merchant"}
                        </button>
                        <button
                          className="remove"
                          disabled={busy}
                          onClick={() =>
                            confirm(
                              "Remove this expense and all its shares?",
                            ) &&
                            void post(
                              { action: "removeExpense", expense: e.id },
                              "Expense removed",
                            )
                          }
                        >
                          <Trash2 size={15} />
                          Remove expense
                        </button>
                      </div>
                    )}
                  </div>
                </details>
              );
            })}
          </div>
        ))}
      </section>
      <div className="expense-side">
        <div className="balance-card">
          <div className="balance-copy">
            {due > 0
              ? "You’re owed"
              : due < 0
                ? "You owe"
                : expenses.length
                  ? "You’re settled up"
                  : "Your balance"}
            <strong>{money(Math.abs(due))}</strong>
            <button onClick={balances} disabled={busy}>
              View balances <ArrowUpRight size={16} />
            </button>
          </div>
          <div className="balance-metrics">
            <div>
              You paid<b>{money(paid)}</b>
            </div>
            <div>
              Your share<b>{money(share)}</b>
            </div>
          </div>
        </div>
        <section className="spend">
          <h2>
            Group spending <small>{money(total)}</small>
          </h2>
          {total > 0 && (
            <>
              <div
                className="ring"
                style={{
                  background:
                    "conic-gradient(" +
                    breakdown.map((b) => b.stop).join(",") +
                    ")",
                }}
              >
                <div>
                  <small>Total spent</small>
                  <b>{money(total)}</b>
                </div>
              </div>
              <div className="legend">
                {breakdown.map((b) => (
                  <button
                    key={b.key}
                    aria-pressed={kind === b.key}
                    onClick={() => category(kind === b.key ? undefined : b.key)}
                  >
                    <i style={{ background: b.color }} />
                    {categories[b.key]}
                    <b>{money(b.value)}</b>
                    <small>{Math.round(b.pct)}%</small>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
      {edit && (
        <Sheet
          label="Edit merchant"
          busy={busy}
          close={() => setEdit(undefined)}
        >
          <div className="bar">
            <h2>Edit merchant</h2>
            <button disabled={busy} onClick={() => setEdit(undefined)}>
              Cancel
            </button>
          </div>
          <p>
            {edit.title} · {money(edit.amount)}
          </p>
          <MerchantPicker
            expenses={expenses}
            tag={tag}
            choose={choose}
            onlyKind={edit.kind}
          />
          {failed && (
            <p role="alert">
              Could not save. Refresh the month and check the current expense.
            </p>
          )}
          <button
            className="primary"
            disabled={busy || !tag?.id || tag.id === edit.merchant?.id}
            onClick={async () => {
              if (!tag?.id) return;
              if (
                await post(
                  {
                    action: "setExpenseMerchant",
                    expense: edit.id,
                    merchant: { id: tag.id },
                  },
                  "Merchant updated",
                )
              )
                setEdit(undefined);
              else fail(true);
            }}
          >
            Save merchant
          </button>
        </Sheet>
      )}
    </div>
  );
}
