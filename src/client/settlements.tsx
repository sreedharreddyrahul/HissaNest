import { useState, useEffect } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Check,
  Clock3,
  Wallet,
  X,
  ReceiptText,
} from "lucide-react";
import { Avatar, Button, Card, Row, Segments, Tabs } from "./ui.tsx";
import { Sheet, MerchantIcon } from "./merchants.tsx";
import { displayDate, indiaDate } from "../shared/dates.ts";
import {
  outstanding,
  settlementGroups,
  splitBreakdown,
} from "../domain/settlements.ts";
import { indiaToday } from "../domain/ledger.ts";
import type { View } from "../contracts/nest.ts";
import type { LedgerCommand } from "./api.ts";
import { money } from "./money.ts";

type Transfer = View["transfers"][number];
type Props = {
  ledger: View;
  guest: boolean;
  me: string;
  name: (id: string) => string;
  busy: boolean;
  period: string;
  month: string;
  nest: string;
  photo?: string;
  move: (step: number) => void;
  reverse: (id: string) => void;
  refresh: (silent?: boolean) => Promise<void>;
  settle: (
    data: Extract<LedgerCommand, { action: "recordPayment" }>,
  ) => Promise<boolean>;
};
const pairKey = (t: Transfer) => t.from + ":" + t.to;
const applied = (t: Transfer) => t.amount - outstanding(t);
const date = (at: string) => displayDate(indiaDate(at));
const paymentTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
});
const method = (view: View) => (view.direct ? "Direct" : "Simplified");

function TransferSheet({
  props: p,
  t,
  close,
}: {
  props: Props;
  t: Transfer;
  close: () => void;
}) {
  const { ledger: v, me, busy, name } = p;
  const paying =
    t.from === me && !t.paid && v.settlementOpen && t.recipientReady;
  const due = outstanding(t);
  const [value, setValue] = useState("");
  const [specific, choose] = useState(false);
  const [ids, pick] = useState<string[]>([]);
  const [review, show] = useState(false);
  const [failed, fail] = useState(false);
  const group = settlementGroups(v.transfers).find((g) => g.from === t.from)!;
  const expenses = p.guest && t.from !== me && !v.direct ? [] : v.expenses;
  const lines = splitBreakdown(expenses, t.from).filter(
    (r) => !v.direct || r.expense.payer === t.to,
  );
  const shares = lines.filter(
    (r) => r.due > 0 && !group.cleared.has(r.expense.id),
  );
  const selected = shares.filter((r) => ids.includes(r.expense.id));
  const amount = specific
    ? selected.reduce((sum, r) => sum + r.due, 0)
    : /^\d+(\.\d{1,2})?$/.test(value)
      ? Math.round(Number(value) * 100)
      : 0;
  const valid = amount > 0 && amount <= due && amount <= 1_000_000_000_000;
  const title = review
    ? "Review payment"
    : paying
      ? "Settle with " + name(t.to)
      : "Transfer details";
  const from = name(t.from),
    to = name(t.to);
  return (
    <Sheet label={title} busy={busy} close={close}>
      <Row>
        <h2 className="wrap-anywhere">{title}</h2>
        <button
          type="button"
          disabled={busy}
          onClick={close}
          aria-label="Close"
        >
          <X size={19} />
        </button>
      </Row>
      <div className="payment-form grid gap-4 mt-4">
        <div className="rounded-2xl bg-brand-soft p-4 [&_.payment-identity>span]:bg-surface">
          <Row className="payment-identity gap-2">
            <Avatar
              name={paying ? to : from}
              src={t.from === me && !paying ? p.photo : undefined}
            />
            <div className="min-w-0 flex-1 text-sm wrap-anywhere">
              <b>
                {from} → {to}
              </b>
              <small className="mt-1">
                {p.period} · {method(v)}
              </small>
            </div>
          </Row>
          <Row className="mt-4 gap-2 flex-wrap">
            <span className="text-sm">
              {t.paid
                ? "Settled"
                : v.settlementOpen
                  ? "Outstanding"
                  : "Estimated"}
            </span>
            <strong className="text-xl tabular-nums">
              {money(t.paid ? t.amount : due)}
            </strong>
          </Row>
        </div>
        {!t.recipientReady && !t.paid && (
          <small>
            The recipient needs to join the Nest before this payment can be
            recorded.
          </small>
        )}
        {paying && !review && (
          <>
            {shares.length > 0 && (
              <Segments
                full
                label="Apply payment by"
                options={["Amount", "Transactions"] as const}
                value={specific ? "Transactions" : "Amount"}
                onChange={(o) => choose(o === "Transactions")}
              />
            )}
            {specific ? (
              <div className="payment-options max-h-[30dvh] overflow-auto">
                {shares.map(({ expense: e, due: n }) => (
                  <label className="settlement-line" key={e.id}>
                    <input
                      type="checkbox"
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
                      <small>{displayDate(e.date)}</small>
                    </span>
                    <b>{money(n)}</b>
                  </label>
                ))}
              </div>
            ) : (
              <>
                <label>
                  Amount paid (₹)
                  <input
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0.00"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => setValue((due / 100).toFixed(2))}
                  >
                    Full amount
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={due < 2}
                    onClick={() =>
                      setValue((Math.floor(due / 2) / 100).toFixed(2))
                    }
                  >
                    Half amount
                  </Button>
                </div>
              </>
            )}
            {amount > due ? (
              <small role="alert" className="text-negative">
                Enter up to {money(due)} for this transfer.
              </small>
            ) : !valid && !!value && !specific ? (
              <small role="alert">
                Enter a positive amount with up to two decimal places.
              </small>
            ) : null}
          </>
        )}
        {paying && (
          <>
            {(specific || review) && (
              <Row>
                <span>Payment</span>
                <b>{money(amount)}</b>
              </Row>
            )}
            {review && specific && (
              <small>{selected.map((r) => r.expense.title).join(", ")}</small>
            )}
            {amount <= due && (
              <Row>
                <span className="text-sm">
                  {v.direct
                    ? "Remaining after payment"
                    : "Total you’ll still owe"}
                </span>
                <b>{money((v.direct ? due : group.pending) - amount)}</b>
              </Row>
            )}
            {failed && (
              <p role="alert">
                Couldn’t confirm this payment. Close and refresh before trying
                again.
              </p>
            )}
            {review ? (
              <>
                <Row>
                  <Avatar small name={from} src={p.photo} />
                  <span className="min-w-0 flex-1 text-sm ml-2 wrap-anywhere">
                    You → {to}
                  </span>
                </Row>
                <small>
                  Confirm only if you’ve already paid {to}. This records the
                  payment without sending money.
                </small>
                <Button
                  disabled={!valid || busy || failed}
                  loading={busy && "Recording…"}
                  onClick={async () => {
                    const ok = await p.settle({
                      action: "recordPayment",
                      month: p.month,
                      revision: v.revision,
                      to: t.to,
                      amount,
                      expenses: specific ? ids : [],
                    });
                    if (ok) close();
                    else fail(true);
                  }}
                >
                  Record {money(amount)}
                </Button>
                <Button
                  variant="link"
                  disabled={busy}
                  onClick={() => show(false)}
                >
                  Edit amount
                </Button>
              </>
            ) : (
              <Button disabled={!valid} onClick={() => show(true)}>
                Review payment
              </Button>
            )}
          </>
        )}
        {!review && (
          <>
            {t.receipts.length > 0 && (
              <div>
                <h3>Payment history</h3>
                {t.receipts
                  .slice()
                  .reverse()
                  .map((r, i) => {
                    const amount = money(r.amount + r.surplus);
                    const payment = r.reversibleId;
                    const when =
                      date(r.at) + " · " + paymentTime.format(new Date(r.at));
                    return (
                      <div key={payment ?? i} className="settlement-line">
                        <span>
                          {r.origin ? "Credit applied" : "Payment recorded"}
                          <small>{when}</small>
                          {r.surplus > 0 && (
                            <small>{money(r.surplus)} carried forward</small>
                          )}
                        </span>
                        <div className="text-right">
                          <b>{amount}</b>
                          {payment && t.from === me && (
                            <Button
                              variant="link"
                              className="block ml-auto text-xs"
                              disabled={busy}
                              aria-label={`Reverse ${amount} payment to ${to} on ${when}`}
                              onClick={() => {
                                if (
                                  confirm(
                                    `Reverse the ${amount} payment record to ${to} from ${when}? No money moves.`,
                                  )
                                ) {
                                  close();
                                  p.reverse(payment);
                                }
                              }}
                            >
                              Reverse
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
            {expenses.length > 0 && (
              <details open={!paying}>
                <summary className="flex items-center gap-2 font-semibold text-sm">
                  <ReceiptText size={16} />
                  {v.direct ? "Pair expenses" : "Balance calculation"}
                </summary>
                {!v.direct && (
                  <small>
                    These are {from === "You" ? "your" : from + "’s"} monthly
                    shares and advances. The Nest combines them across
                    recipients.
                  </small>
                )}
                {expenses.map((e) => {
                  const n = v.direct
                    ? e.payer === t.to
                      ? e.shares[t.from]
                      : e.payer === t.from
                        ? -e.shares[t.to]
                        : 0
                    : (e.shares[t.from] ?? 0) -
                      (e.payer === t.from ? e.amount : 0);
                  return n ? (
                    <div key={e.id} className="settlement-line">
                      <MerchantIcon tag={e.merchant} />
                      <span>
                        {e.title}
                        <small>
                          {displayDate(e.date)} · {name(e.payer)} paid
                        </small>
                      </span>
                      <b className={n < 0 ? "text-positive" : ""}>
                        {n < 0 ? "−" : ""}
                        {money(n)}
                      </b>
                    </div>
                  ) : null;
                })}
              </details>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

export function Settlements(p: Props) {
  const { ledger: v, me, name } = p;
  const [tab, select] = useState<"Pending" | "Settled">("Pending");
  const [selection, open] = useState<{
    transfer: Transfer;
    revision: number;
  }>();
  const selected =
    selection?.revision === v.revision ? selection.transfer : undefined;
  const pending = v.transfers.filter((t) => !t.paid);
  const outgoing = pending.filter((t) => t.from === me),
    incoming = pending.filter((t) => t.to === me);
  const other = pending.filter((t) => t.from !== me && t.to !== me);
  const settled = v.transfers
    .filter((t) => t.paid)
    .sort((a, b) => (b.settledAt ?? "").localeCompare(a.settledAt ?? ""));
  const total = (list: Transfer[]) =>
    list.reduce((sum, t) => sum + outstanding(t), 0);
  const ready = v.settlementOpen;
  const otherMonths = (v.outstandingMonths ?? []).filter((m) => m !== p.month);
  const index = (m: string) =>
    Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  useEffect(() => {
    if (ready) return;
    const check = () => {
      if (!document.hidden && indiaToday() >= v.opensOn && !p.busy)
        void p.refresh(true);
    };
    const id = setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, [ready, v.opensOn, p.busy, p.refresh]);
  const rows = (list: Transfer[]) =>
    list.map((t) => {
      const pay = t.from === me,
        receive = t.to === me;
      const who = pay
        ? name(t.to)
        : receive
          ? name(t.from)
          : name(t.from) + " → " + name(t.to);
      const count = v.direct
        ? v.expenses.filter(
            (e) =>
              (e.payer === t.from && e.shares[t.to]) ||
              (e.payer === t.to && e.shares[t.from]),
          ).length
        : 0;
      const canPay = pay && ready && !t.paid && t.recipientReady;
      const part = applied(t);
      return (
        <button
          key={pairKey(t)}
          className="transfer-row"
          disabled={p.busy}
          onClick={() => open({ transfer: t, revision: v.revision })}
        >
          <Avatar name={who} small />
          <span className="flex-1 min-w-0 wrap-anywhere text-left">
            <b className="font-semibold">{who}</b>
            <small className="mt-1 font-normal">
              {t.paid && t.settledAt
                ? (pay ? "Paid" : receive ? "Received" : "Settled") +
                  " · " +
                  date(t.settledAt)
                : part
                  ? money(part) + " of " + money(t.amount) + " settled"
                  : count
                    ? count + (count === 1 ? " expense" : " expenses")
                    : ready
                      ? "View breakdown"
                      : "Estimate"}
            </small>
            {!t.paid && part > 0 && (
              <span className="block rounded-full h-1 bg-line mt-2 max-w-36 overflow-hidden">
                <span
                  className="block bg-brand h-full"
                  style={{ width: (100 * part) / t.amount + "%" }}
                />
              </span>
            )}
          </span>
          <b
            className={`tabular-nums font-semibold ${receive ? "text-positive" : ""}`}
          >
            {money(t.paid ? t.amount : outstanding(t))}
          </b>
          {canPay ? (
            <span className="bg-brand text-surface rounded-control px-3 py-2 text-[13px] font-medium">
              Settle
            </span>
          ) : (
            <ChevronRight className="text-muted shrink-0" size={16} />
          )}
        </button>
      );
    });
  const list = (title: string, items: Transfer[]) =>
    items.length > 0 && (
      <div className="mt-5">
        <h3 className="text-xs text-muted tracking-wider uppercase">{title}</h3>
        {rows(items)}
      </div>
    );
  const metrics = [
    ["You owe", outgoing, ArrowUpRight],
    ["You’ll receive", incoming, ArrowDownLeft],
  ] as const;
  return (
    <div className="settlements grid gap-4 min-[1080px]:grid-cols-[minmax(270px,0.75fr)_minmax(0,1.65fr)] items-start">
      <Card className="bg-linear-to-br from-brand-soft/70 to-surface">
        <Row className="flex-wrap gap-2">
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${ready ? "text-positive" : "text-muted"}`}
          >
            {ready ? <Check size={16} /> : <Clock3 size={15} />}
            {ready ? "Settlements open" : "Opens " + displayDate(v.opensOn)}
          </span>
          <span className="text-xs font-medium text-brand bg-surface px-2 py-1 rounded-lg">
            {method(v)}
          </span>
        </Row>
        <div className="grid grid-cols-2 min-[1080px]:grid-cols-1 gap-5 mt-5">
          {metrics.map(([label, items, Icon]) => (
            <div key={label} className="min-w-0">
              <div className="flex items-center gap-1.5 text-[13px] text-muted">
                <Icon size={16} />
                {label}
              </div>
              <strong className="block my-1 tracking-tight text-[clamp(19px,4vw,26px)] tabular-nums wrap-anywhere">
                {money(total(items))}
              </strong>
              <small>{items.length} pending</small>
            </div>
          ))}
        </div>
        {v.locked && (
          <small className="mt-4">Archived month · expenses locked</small>
        )}
        {!ready && (
          <small className="mt-4">
            Estimates can change before payments open.
          </small>
        )}
        <Row className="mt-4 gap-2 border-0 border-t border-solid border-line pt-3">
          <span className="text-[13px] text-muted">{p.period}</span>
          <button
            type="button"
            className="text-brand size-8 rounded-lg hover:bg-brand-soft"
            aria-label="Refresh balances"
            title="Refresh balances"
            disabled={p.busy}
            onClick={() => void p.refresh(true)}
          >
            <RefreshCw size={16} />
          </button>
        </Row>
        {otherMonths.length > 0 && (
          <label className="mt-3 text-xs">
            Other pending months
            <span className="select-box">
              <select
                value=""
                disabled={p.busy}
                onChange={(e) => p.move(index(e.target.value) - index(p.month))}
              >
                <option disabled value="">
                  Choose month
                </option>
                {otherMonths.map((m) => (
                  <option key={m} value={m}>
                    {new Date(m + "T12:00Z").toLocaleDateString("en-IN", {
                      month: "long",
                      year: "numeric",
                    })}
                  </option>
                ))}
              </select>
            </span>
          </label>
        )}
      </Card>
      <Card className="@container [&>div[role=group]>button]:text-[13px] [&>div[role=group]]:gap-4">
        <Tabs
          label="Transfer status"
          options={["Pending", "Settled"] as const}
          value={tab}
          onChange={select}
        />
        {tab === "Settled" ? (
          settled.length ? (
            rows(settled)
          ) : (
            <p className="py-8 text-center">No completed transfers yet.</p>
          )
        ) : (
          <>
            {list(ready ? "You need to pay" : "You may owe", outgoing)}
            {list("You’ll receive", incoming)}
            {!outgoing.length && !incoming.length && (
              <div className="py-7 text-center">
                <Wallet className="text-brand" size={24} />
                <p className="mt-2">
                  {!v.expenses.length && !v.transfers.length
                    ? "No shared expenses yet."
                    : "You have no pending transfers."}
                </p>
              </div>
            )}
            {!!v.credits?.length && (
              <details>
                <summary className="text-sm font-semibold">
                  Available credits · {v.credits.length}
                </summary>
                {v.credits.map((credit, i) => (
                  <div className="settlement-line" key={i}>
                    <span>
                      {name(credit.from)} → {name(credit.to)}
                      <small>From {credit.origin.slice(0, 7)}</small>
                    </span>
                    <b>{money(credit.amount)}</b>
                  </div>
                ))}
              </details>
            )}
            {!p.guest && other.length > 0 && (
              <details className="group">
                <summary className="text-sm font-semibold flex justify-between">
                  Other Nest transfers · {other.length}
                  <ChevronDown size={16} className="group-open:rotate-180" />
                </summary>
                {rows(other)}
              </details>
            )}
          </>
        )}
      </Card>
      {selected && (
        <TransferSheet props={p} t={selected} close={() => open(undefined)} />
      )}
    </div>
  );
}
