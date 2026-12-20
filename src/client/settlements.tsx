import { useEffect, useState } from "react";
import { ChevronDown, CircleCheck, History } from "lucide-react";
import { displayDate, indiaDate } from "../shared/dates.ts";
import {
  outstanding,
  shareStatus,
  settlementGroups,
  splitBreakdown,
} from "../domain/settlements.ts";
import type { Expense, Transfer } from "../domain/ledger.ts";
import type { View } from "../contracts/nest.ts";
import { api, type LedgerCommand } from "./api.ts";
import { MerchantIcon, Sheet } from "./merchants.tsx";
import { money } from "./money.ts";
import "./settlements.css";

type Group = ReturnType<typeof settlementGroups>[number];
type Props = {
  payments: Transfer[];
  expenses: Expense[];
  locked: boolean;
  me: string;
  name: (id: string) => string;
  busy: boolean;
  period: string;
  nest: string;
  months: string[];
  credits: NonNullable<View["credits"]>;
  settle: (
    data: Extract<LedgerCommand, { action: "recordPayment" }>,
  ) => Promise<boolean>;
};
const monthLabel = (month: string) =>
  new Date(month + "T12:00Z").toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

function Breakdown({
  group,
  expenses,
  name,
  locked,
}: { group: Group } & Pick<Props, "expenses" | "name" | "locked">) {
  const lines = splitBreakdown(expenses, group.from);
  return (
    <div className="settlement-lines">
      {group.recipients.map((t) => (
        <div key={t.to} className="settlement-line">
          <span>
            To {name(t.to)}
            <small>
              {money(t.amount - outstanding(t))} {locked ? "paid" : "credit"} of{" "}
              {money(t.amount)}
            </small>
          </span>
          <b>{money(outstanding(t))} left</b>
        </div>
      ))}
      <h3>Transactions · {lines.length}</h3>
      {lines.map(({ expense: e, due, share, advance }) => (
        <div key={e.id} className="settlement-line">
          <MerchantIcon tag={e.merchant} />
          <span>
            {e.merchant && e.merchant.name !== e.title
              ? e.merchant.name + " · "
              : ""}
            {e.title}
            <small>
              {displayDate(e.date)} ·{" "}
              {advance ? "Paid " + money(advance) + " · " : ""}Share{" "}
              {money(share)}
            </small>
          </span>
          <b className={due < 0 ? "offset" : ""}>
            {due < 0 ? "−" : ""}
            {money(due)}
            {locked && due > 0 && <small>{shareStatus(group, e.id)}</small>}
          </b>
        </div>
      ))}
      <div className="settlement-line settlement-total">
        <strong>Monthly total</strong>
        <b>{money(group.total)}</b>
      </div>
    </div>
  );
}

function PaymentForm({
  view,
  month,
  props,
  close,
}: {
  view: View;
  month: string;
  props: Props;
  close: () => void;
}) {
  const { me, name, busy, settle } = props;
  const group = settlementGroups(view.transfers).find(
    (g) => g.from === me && !g.paid,
  );
  const recipients = group?.recipients.filter((t) => !t.paid) ?? [];
  const [recipient, choose] = useState(recipients[0]?.to);
  const [specific, mode] = useState(false);
  const [ids, pick] = useState<string[]>([]);
  const [value, set] = useState("");
  const [failed, fail] = useState(false);
  const target = recipients.find((t) => t.to === recipient);
  if (!group || !target)
    return <p>This month has been cleared. Refresh to see current balances.</p>;
  const due = outstanding(target);
  const lines = splitBreakdown(view.expenses, me).filter(
    (r) => r.due > 0 && !group.cleared.has(r.expense.id),
  );
  const selected = lines.filter((r) => ids.includes(r.expense.id));
  const amount = specific
    ? selected.reduce((s, r) => s + r.due, 0)
    : /^\d+(\.\d{1,2})?$/.test(value)
      ? Math.round(Number(value) * 100)
      : 0;
  const valid =
    amount > 0 && amount <= 1_000_000_000_000 && (!specific || amount <= due);
  const extra = Math.max(0, amount - due);
  const left = group.pending - Math.min(amount, due);
  return (
    <>
      <label>
        Paid to
        <select
          disabled={busy}
          value={recipient}
          onChange={(e) => {
            choose(e.target.value);
            pick([]);
            set("");
          }}
        >
          {recipients.map((t) => (
            <option key={t.to} value={t.to}>
              {name(t.to)} · {money(outstanding(t))} pending
            </option>
          ))}
        </select>
      </label>
      <div className="payment-modes">
        {["Amount", "Transactions"].map((label, i) => (
          <button
            key={label}
            disabled={busy}
            aria-pressed={specific === !!i}
            onClick={() => mode(!!i)}
          >
            {label}
          </button>
        ))}
      </div>
      {specific ? (
        <>
          <small>
            Select your unpaid shares. Your own advances are already deducted
            from the monthly balance.
          </small>
          <div className="payment-options">
            {lines.map(({ expense: e, due }) => (
              <label key={e.id} className="settlement-line">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={ids.includes(e.id)}
                  onChange={(ev) =>
                    pick(
                      ev.target.checked
                        ? [...ids, e.id]
                        : ids.filter((id) => id !== e.id),
                    )
                  }
                />
                <span>
                  {e.title}
                  <small>
                    {displayDate(e.date)} · {name(e.payer)} paid
                  </small>
                </span>
                <b>{money(due)}</b>
              </label>
            ))}
          </div>
          {extra > 0 && (
            <p role="alert">
              Selected shares exceed this recipient’s balance. Choose fewer or
              enter an amount.
            </p>
          )}
        </>
      ) : (
        <>
          <label>
            Amount paid (₹)
            <input
              inputMode="decimal"
              disabled={busy}
              value={value}
              placeholder="0.00"
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <button
            className="link"
            disabled={busy}
            onClick={() => set((due / 100).toFixed(2))}
          >
            Use remaining {money(due)}
          </button>
        </>
      )}
      <div className="payment-preview" aria-live="polite">
        <div className="bar">
          <b>{specific ? ids.length + " selected" : "Payment"}</b>
          <b>{money(amount)}</b>
        </div>
        <small>
          {money(left)} pending for {monthLabel(month)}
        </small>
        {extra > 0 && !specific && (
          <small>
            {money(extra)} credit with {name(recipient)} from next month.
          </small>
        )}
        <small>
          {!left
            ? "All your shares for this month will be marked paid."
            : specific
              ? "Only the selected shares will be marked paid."
              : "Individual shares remain unmarked."}
        </small>
      </div>
      {failed && (
        <p role="alert">
          Couldn’t confirm this payment. Close and refresh to check the latest
          balance before retrying.
        </p>
      )}
      <button
        className="primary"
        disabled={busy || !valid || failed}
        onClick={async () => {
          const details = specific
            ? selected
                .map((r) => r.expense.title + " · " + money(r.due))
                .join("\n")
            : "";
          if (
            !confirm(
              [
                "Record " +
                  money(amount) +
                  " paid to " +
                  name(recipient) +
                  " for " +
                  monthLabel(month) +
                  "?",
                details,
                extra
                  ? money(extra) +
                    " will carry forward with " +
                    name(recipient) +
                    "."
                  : "",
                !left
                  ? "All your shares will be marked paid."
                  : specific
                    ? "Mark these shares as paid?"
                    : "No individual shares will be marked paid.",
                "This records a payment only. No money moves.",
              ]
                .filter(Boolean)
                .join("\n"),
            )
          )
            return;
          if (
            await settle({
              action: "recordPayment",
              month,
              revision: view.revision,
              to: recipient,
              amount,
              expenses: specific ? ids : [],
            })
          )
            close();
          else fail(true);
        }}
      >
        Confirm {money(amount)}
      </button>
    </>
  );
}

function PaymentSheet({ props, close }: { props: Props; close: () => void }) {
  const [month, select] = useState(props.months[0]);
  const [view, load] = useState<View>();
  const [failed, fail] = useState(false);
  const { nest, busy } = props;
  useEffect(() => {
    let live = true;
    api({ action: "read", stay: nest, month }).then(
      (v) => {
        if (live) load(v);
      },
      () => {
        if (live) fail(true);
      },
    );
    return () => {
      live = false;
    };
  }, [nest, month]);
  return (
    <Sheet label="Record payment" busy={busy} close={close}>
      <div className="bar">
        <h2>Record payment</h2>
        <button disabled={busy} onClick={close}>
          Cancel
        </button>
      </div>
      <div className="payment-form">
        <label>
          Settlement month
          <select
            disabled={busy}
            value={month}
            onChange={(e) => {
              load(undefined);
              fail(false);
              select(e.target.value);
            }}
          >
            {props.months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </label>
        {view ? (
          <PaymentForm
            key={month}
            view={view}
            month={month}
            props={props}
            close={close}
          />
        ) : (
          <p>
            {failed
              ? "Couldn’t load balances. Close and try again."
              : "Loading balances…"}
          </p>
        )}
      </div>
    </Sheet>
  );
}

export function Settlements(props: Props) {
  const {
    payments,
    expenses,
    locked,
    name,
    busy,
    period,
    me,
    months,
    credits,
  } = props;
  const [review, show] = useState(false);
  const groups = settlementGroups(payments).sort(
    (a, b) => Number(b.from === me) - Number(a.from === me),
  );
  const history = payments
    .flatMap((t) =>
      (t.receipts ?? []).map((r) => ({ ...r, from: t.from, to: t.to })),
    )
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <>
      <h2>
        {locked ? "Monthly settlements" : "Estimated payments"} · {period}
      </h2>
      {credits.map((c, i) => (
        <p key={i}>
          {name(c.from)} · {money(c.amount)} credit with {name(c.to)} from{" "}
          {monthLabel(c.origin)}. Applies to the next finalized balance between
          them.
        </p>
      ))}
      {!expenses.length ? (
        <p>Add expenses to calculate balances.</p>
      ) : !groups.length ? (
        <p>Everyone’s share is covered.</p>
      ) : (
        <p>
          {locked
            ? groups.every((g) => g.paid)
              ? "Everyone has settled up."
              : "Each person records their own payments."
            : "You can record payments once an admin finalizes this month."}
        </p>
      )}
      {groups.map((g) => (
        <details className="settlement-record" key={g.from}>
          <summary>
            {g.paid ? (
              <CircleCheck className="offset" size={22} />
            ) : (
              <span className="split-avatar">{name(g.from).slice(0, 1)}</span>
            )}
            <span>
              <b>
                {name(g.from)} →{" "}
                {g.recipients.map((t) => name(t.to)).join(", ")}
              </b>
              <small>
                {money(g.total - g.pending)} {locked ? "paid" : "credit"} of{" "}
                {money(g.total)}
              </small>
            </span>
            <strong>
              {g.paid ? (locked ? "Settled" : "Covered") : money(g.pending)}
              {!g.paid && <small>Pending</small>}
            </strong>
            <ChevronDown size={17} />
          </summary>
          <Breakdown
            group={g}
            expenses={expenses}
            name={name}
            locked={locked}
          />
        </details>
      ))}
      {!!months.length && (
        <button className="primary" disabled={busy} onClick={() => show(true)}>
          Record payment
        </button>
      )}
      <div className="settlement-history">
        <h2>
          <History size={19} /> Settlement history
        </h2>
        {history.length ? (
          history.map((r, i) => (
            <div className="settlement-line" key={i}>
              <span>
                {name(r.from)} → {name(r.to)}
                <small>
                  {displayDate(indiaDate(r.at))} ·{" "}
                  {r.origin
                    ? "Credit from " + monthLabel(r.origin)
                    : r.expenses.length
                      ? expenses
                          .filter((e) => r.expenses.includes(e.id))
                          .map((e) => e.title)
                          .join(", ")
                      : "Amount only"}
                </small>
                {!!r.surplus && (
                  <small>
                    {money(r.amount)} applied · {money(r.surplus)} carried
                    forward
                  </small>
                )}
              </span>
              <b>{money(r.amount + r.surplus)}</b>
            </div>
          ))
        ) : (
          <p>No settlements recorded for {period}.</p>
        )}
      </div>
      {review && months.length > 0 && (
        <PaymentSheet props={props} close={() => show(false)} />
      )}
    </>
  );
}
