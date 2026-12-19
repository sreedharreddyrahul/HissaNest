import { useState } from "react";
import { ChevronDown, CircleCheck, History } from "lucide-react";
import { displayDate, indiaDate } from "../shared/dates.ts";
import { settlementGroups, splitBreakdown } from "../domain/settlements.ts";
import type { Expense, Transfer } from "../domain/ledger.ts";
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
  settle: () => Promise<boolean>;
};
function Breakdown({
  group,
  expenses,
  name,
}: { group: Group } & Pick<Props, "expenses" | "name">) {
  const lines = splitBreakdown(expenses, group.from);
  return (
    <div className="settlement-lines">
      <h3>{group.paid ? "Reported payments" : "Pay to"}</h3>
      {group.recipients.map((t) => (
        <div key={t.to} className="settlement-line">
          <span>{name(t.to)}</span>
          <b>{money(t.amount)}</b>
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
          </b>
        </div>
      ))}
      <div className="settlement-line settlement-total">
        <strong>{group.paid ? "Settled" : "Total owed"}</strong>
        <b>{money(group.total)}</b>
      </div>
    </div>
  );
}
export function Settlements({
  payments,
  expenses,
  locked,
  me,
  name,
  busy,
  period,
  settle,
}: Props) {
  const [review, show] = useState(false);
  const groups = settlementGroups(payments);
  const mine = groups.find((g) => g.from === me && !g.paid);
  const pending = groups
    .filter((g) => !g.paid)
    .sort((a, b) => Number(b.from === me) - Number(a.from === me));
  const history = groups
    .filter((g) => g.paid)
    .sort((a, b) => (b.settledAt ?? "").localeCompare(a.settledAt ?? ""));
  const row = (g: Group) => (
    <details className="settlement-record" key={g.from}>
      <summary>
        {g.paid ? (
          <CircleCheck className="offset" size={22} />
        ) : (
          <span className="split-avatar">{name(g.from).slice(0, 1)}</span>
        )}
        <span>
          <b>
            {name(g.from)}{" "}
            {g.paid ? "settled up" : g.from === me ? "owe" : "owes"}
          </b>
          <small>
            {g.settledAt && displayDate(indiaDate(g.settledAt)) + " · "}To{" "}
            {g.recipients
              .map((t) => (t.to === me ? "you" : name(t.to)))
              .join(", ")}
          </small>
        </span>
        <strong>{money(g.total)}</strong>
        <ChevronDown size={17} />
      </summary>
      <Breakdown group={g} expenses={expenses} name={name} />
    </details>
  );
  return (
    <>
      <h2>{locked ? "Outstanding payments" : "Estimated payments"}</h2>
      {!expenses.length ? (
        <p>Add expenses to calculate balances.</p>
      ) : !pending.length ? (
        <p>
          {history.length
            ? "Everyone has settled up."
            : "Everyone’s share is covered."}
        </p>
      ) : (
        <>
          <p>
            {locked
              ? "Each person confirms their own payments."
              : "Review the estimate below. You can settle up once the admin finalizes the month."}
          </p>
          {pending.map(row)}
          {mine && (
            <button
              disabled={busy || !locked}
              className="primary"
              onClick={() => show(true)}
            >
              Settle up · {money(mine.total)}
            </button>
          )}
        </>
      )}
      <div className="settlement-history">
        <h2>
          <History size={19} />
          Settlement history
        </h2>
        {history.length ? (
          <>
            {history.map(row)}
            <small>Payments are self-reported by the person who paid.</small>
          </>
        ) : (
          <p>No settlements recorded for {period}.</p>
        )}
      </div>
      {mine && review && locked && (
        <Sheet label="Settle up" busy={busy} close={() => show(false)}>
          <div className="bar">
            <h2>Settle up</h2>
            <button disabled={busy} onClick={() => show(false)}>
              Cancel
            </button>
          </div>
          <p>
            {period} · Confirm only after paying everyone listed. This records
            your full payment and sends no money.
          </p>
          <Breakdown group={mine} expenses={expenses} name={name} />
          <button
            disabled={busy}
            className="primary"
            onClick={async () => {
              await settle();
              show(false);
            }}
          >
            I’ve paid {money(mine.total)}
          </button>
        </Sheet>
      )}
    </>
  );
}
