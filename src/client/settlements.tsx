import { DetailSkeleton } from "./skeletons.tsx";
import { useContext } from "react";
import { PageActivity } from "./loading.tsx";
import { Button, Row, Segments, Avatar, Card } from "./ui.tsx";
import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  CircleCheck,
  History,
  LockKeyhole,
  Clock3,
  Wallet,
  ReceiptText,
  ArrowRight,
  X,
} from "lucide-react";
import { displayDate, indiaDate } from "../shared/dates.ts";
import {
  directSettlements,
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

type Group = ReturnType<typeof settlementGroups>[number];
type Props = {
  showDirectBalances: boolean;
  guest: boolean;
  payments: Transfer[];
  expenses: Expense[];
  locked: boolean;
  me: string;
  name: (id: string) => string;
  busy: boolean;
  period: string;
  month: string;
  notice?: string;
  finalize?: () => void;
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
      {group.recipients.length > 1 && (
        <h3>All transfers from {name(group.from)}</h3>
      )}
      {group.recipients.map((t) => (
        <div key={t.to} className="settlement-line">
          <span>
            To {name(t.to)}
            {t.amount > outstanding(t) && (
              <small>
                {money(t.amount - outstanding(t))}{" "}
                {locked ? "settled" : "credit"} of {money(t.amount)}
              </small>
            )}
          </span>
          <b>{money(outstanding(t))} left</b>
        </div>
      ))}
      {!!lines.length && <h3>Transactions · {lines.length}</h3>}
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
  const recording = useContext(PageActivity) === "recordPayment";
  const { me, busy, settle } = props;
  const name = (id: string) =>
    id === me ? "You" : (view.relatedNames?.[id] ?? props.name(id));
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
      <Segments
        full
        disabled={busy}
        label="Apply payment by"
        options={["Amount", "Transactions"] as const}
        value={specific ? "Transactions" : "Amount"}
        onChange={(option) => mode(option === "Transactions")}
      />
      {specific ? (
        <>
          <small>
            Select your unpaid shares. Your own advances are already deducted
            from the monthly balance.
          </small>
          <div className="payment-options max-h-[30dvh] overflow-auto">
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
          <Button
            variant="link"
            disabled={busy}
            onClick={() => set((due / 100).toFixed(2))}
          >
            Use full balance · {money(due)}
          </Button>
        </>
      )}
      <div
        className="rounded-xl p-4 bg-brand-soft tabular-nums [&_small]:mt-1.5"
        aria-live="polite"
      >
        <Row>
          <b>{specific ? ids.length + " selected" : "Payment"}</b>
          <b>{money(amount)}</b>
        </Row>
        <Row className="mt-3 text-[13px]">
          <span>Still owed to {name(recipient)}</span>
          <b>{money(Math.max(0, due - amount))}</b>
        </Row>
        {recipients.length > 1 && (
          <small>
            {money(left)} left across {monthLabel(month)}
          </small>
        )}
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
      <Button
        loading={recording && "Recording…"}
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
        {valid ? "Record " + money(amount) : "Record payment"}
      </Button>
    </>
  );
}

function PaymentSheet({ props, close }: { props: Props; close: () => void }) {
  const [month, select] = useState(
    props.months.includes(props.month) ? props.month : props.months[0],
  );
  const [view, load] = useState<View>();
  const [failed, fail] = useState(false);
  const { nest, busy } = props;
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    api({ action: "read", stay: nest, month }, controller.signal).then(
      (v) => {
        if (live) load(v);
      },
      () => {
        if (live) fail(true);
      },
    );
    return () => {
      controller.abort();
      live = false;
    };
  }, [nest, month]);
  return (
    <Sheet label="Record payment" busy={busy} close={close}>
      <Row>
        <h2>Record payment</h2>
        <button aria-label="Close" disabled={busy} onClick={close}>
          <X size={19} />
        </button>
      </Row>
      <p className="mb-4 mt-1 text-[13px]">
        {props.showDirectBalances &&
          "Check the recipient before recording. Payments combine debts across the Nest, so the recipient may differ from the original payer. "}
        Log a payment you’ve already made. No money moves here.
      </p>
      <div className="payment-form grid grid-cols-1 gap-3.5">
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
        ) : failed ? (
          <p role="alert">Couldn’t load balances. Close and try again.</p>
        ) : (
          <DetailSkeleton label="Loading balances…" />
        )}
      </div>
    </Sheet>
  );
}

function Progress({
  payments,
  locked,
  guest,
}: Pick<Props, "payments" | "locked" | "guest">) {
  const total = payments.reduce((sum, t) => sum + t.amount, 0);
  const left = payments.reduce((sum, t) => sum + outstanding(t), 0);
  const covered = total - left;
  const percent = total ? (covered / total) * 100 : 0;
  const label = guest ? "Your transfers" : "Nest transfers";
  return (
    <div className="min-w-0">
      <Row>
        <h2 className="text-[15px]">{label}</h2>
        <b className="tabular-nums">{money(total)}</b>
      </Row>
      <div className="mt-4 mb-3 h-2.5 rounded-full bg-brand-soft overflow-hidden">
        <div
          className="h-full bg-brand rounded-full"
          style={{ width: percent + "%" }}
        />
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-caption tabular-nums text-muted">
        <span>
          <i className="inline-block size-2 rounded-full bg-brand mr-1" />
          {locked ? "Settled" : "Credit"} · {money(covered)}
        </span>
        <span>
          {locked ? "Pending" : "Estimated due"} · {money(left)}
        </span>
      </div>
    </div>
  );
}

function Activity({
  payments,
  guest,
  name,
  expenses,
  locked,
  period,
  credits,
}: Props) {
  const history = payments
    .flatMap((t) =>
      (t.receipts ?? []).map((r) => ({ ...r, from: t.from, to: t.to })),
    )
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <Card>
      <h2>
        <History size={19} className="text-brand" />
        {guest ? "Your history" : "Payment history"}
      </h2>
      {history.length ? (
        <div className="mt-3 max-h-[52dvh] overflow-auto">
          {history.map((r, i) => (
            <div className="flex items-start gap-2.5 py-3" key={i}>
              <CircleCheck
                className="text-positive shrink-0 mt-0.5"
                size={17}
              />
              <div className="min-w-0 flex-1 wrap-anywhere">
                <Row>
                  <b className="font-medium">
                    {name(r.from)} → {name(r.to)}
                  </b>
                  <b className="tabular-nums">{money(r.amount + r.surplus)}</b>
                </Row>
                <small className="mt-1">
                  {displayDate(indiaDate(r.at))} ·{" "}
                  {r.origin
                    ? "Credit from " + monthLabel(r.origin)
                    : expenses
                        .filter((e) => r.expenses.includes(e.id))
                        .map((e) => e.title)
                        .join(", ") || "Payment"}
                </small>
                {!!r.surplus && (
                  <small>
                    {money(r.amount)} applied · {money(r.surplus)} carried
                    forward
                  </small>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-5 rounded-xl bg-canvas p-5 text-center">
          <ReceiptText className="text-muted" size={25} />
          <div className="mt-2 font-medium">No payments recorded</div>
          <small className="mt-1">
            {locked
              ? "Payments for " + period + " will appear here."
              : "Recording opens after finalization."}
          </small>
        </div>
      )}
      {!!credits.length && (
        <div className="mt-4 border-0 border-t border-solid border-line pt-4">
          <b>Available credits</b>
          {credits.map((c, i) => (
            <div key={i} className="settlement-line">
              <span>
                {name(c.from)} → {name(c.to)}
                <small>From {monthLabel(c.origin)}</small>
              </span>
              <b className="text-positive">{money(c.amount)}</b>
            </div>
          ))}
          <small>
            Applied to the next finalized balance between the same people.
          </small>
        </div>
      )}
    </Card>
  );
}

function DirectBreakdown({
  pairs,
  me,
  guest,
  name,
}: Pick<Props, "me" | "guest" | "name"> & {
  pairs: ReturnType<typeof directSettlements>;
}) {
  const [filter, select] = useState<"All" | "Mine">("All");
  const visible =
    filter === "Mine"
      ? pairs.filter((p) => p.from === me || p.to === me)
      : pairs;
  return (
    <>
      <Row className="flex-wrap gap-3">
        <h2>
          By pair{" "}
          <small className="rounded-full px-2 py-0.5 bg-brand-soft text-brand">
            {visible.length}
          </small>
        </h2>
        {!guest && pairs.length > 0 && (
          <Segments
            label="Balance scope"
            options={["All", "Mine"] as const}
            value={filter}
            onChange={select}
          />
        )}
      </Row>
      <p className="text-[13px] mt-2 mb-4">
        Select a pair to see how their expenses offset each other.
      </p>
      {!visible.length && (
        <p className="py-6 text-center">
          {guest || filter === "Mine"
            ? "You have no direct balances."
            : "No direct balances this month."}
        </p>
      )}
      {visible.map(({ from, to, amount, lines }) => (
        <details className="settlement-record" key={from + ":" + to}>
          <summary>
            <Avatar small name={name(from)} />
            <span className="min-w-0 flex-1">
              <b className="flex flex-wrap items-center gap-x-1.5">
                {name(from)}{" "}
                <ArrowRight aria-label="to" size={14} className="text-muted" />{" "}
                {name(to)}
              </b>
              <small className="mt-1">
                {lines.length} {lines.length === 1 ? "expense" : "expenses"}
              </small>
            </span>
            <strong
              className={
                to === me ? "text-positive" : from === me ? "text-brand" : ""
              }
            >
              {money(amount)}
            </strong>
            <ChevronDown size={16} className="text-muted" />
          </summary>
          <div className="settlement-lines">
            {lines.map(({ expense: e, amount: share }) => (
              <div key={e.id} className="settlement-line">
                <MerchantIcon tag={e.merchant} />
                <span>
                  {e.title}
                  <small>
                    {displayDate(e.date)} · {name(e.payer)} paid
                  </small>
                </span>
                <b className={share < 0 ? "offset" : ""}>
                  {share < 0 ? "−" : ""}
                  {money(share)}
                </b>
              </div>
            ))}
            <div className="settlement-line settlement-total">
              <strong>Net amount</strong>
              <b>{money(amount)}</b>
            </div>
          </div>
        </details>
      ))}
    </>
  );
}

function TransferRoute({
  transfer,
  locked,
  me,
  name,
}: Pick<Props, "locked" | "me" | "name"> & { transfer: Transfer }) {
  const { from, to, amount, paid } = transfer;
  const left = outstanding(transfer);
  const applied = amount - left;
  return (
    <span className="transfer-route">
      <span className="transfer-party">
        <Avatar small name={name(from)} />
        <b>{name(from)}</b>
      </span>
      <span className="grid justify-items-center gap-1 min-w-0">
        <b
          className={`text-[15px] tabular-nums ${paid || to === me ? "text-positive" : from === me ? "text-brand" : "text-ink"}`}
        >
          {money(paid ? amount : left)}
        </b>
        <span aria-hidden="true" className="transfer-arrow" />
        {(locked || paid || applied > 0) && (
          <small
            className={`font-medium text-center ${paid ? "text-positive" : "text-muted"}`}
          >
            {paid
              ? locked
                ? "Settled"
                : "Covered"
              : applied > 0
                ? money(applied) + (locked ? " settled" : " credit applied")
                : "Pending"}
          </small>
        )}
      </span>
      <span className="transfer-party [&_.split-avatar]:bg-emerald-50 [&_.split-avatar]:text-positive">
        <Avatar small name={name(to)} />
        <b>
          <span className="sr-only">to </span>
          {name(to)}
        </b>
      </span>
    </span>
  );
}

function TransferList({ payments, expenses, guest, me, locked, name }: Props) {
  const [filter, select] = useState<"All" | "Pending" | "Settled">("All");
  const groups = settlementGroups(payments);
  const showProgress = locked || payments.some((t) => t.estimatedCredit);
  const visible = (
    !locked || filter === "All"
      ? groups
      : settlementGroups(
          payments.filter((t) => t.paid === (filter === "Settled")),
        )
  ).sort(
    (a, b) =>
      Number(a.paid) - Number(b.paid) ||
      Number(b.from === me) - Number(a.from === me),
  );
  return (
    <>
      <Row className="flex-wrap">
        <h2>{locked ? "Transfers" : "Estimated transfers"}</h2>
        {!showProgress && payments.length > 0 && (
          <b className="text-brand tabular-nums">
            {money(payments.reduce((sum, t) => sum + t.amount, 0))}
          </b>
        )}
        {locked && groups.length > 0 && (
          <Segments
            label="Transfer status"
            options={["All", "Pending", "Settled"] as const}
            value={filter}
            onChange={select}
          />
        )}
      </Row>
      {showProgress && (
        <div className="mt-4 mb-5 rounded-xl bg-canvas p-4">
          <Progress payments={payments} locked={locked} guest={guest} />
        </div>
      )}
      {!visible.length && (
        <div className="py-8 text-center">
          <Wallet className="text-brand mb-3" size={28} />
          <p>
            {groups.length
              ? filter === "Pending"
                ? "No payments pending."
                : "No completed transfers yet."
              : !expenses.length
                ? guest
                  ? "No transactions for you this month."
                  : "Add expenses to calculate balances."
                : guest
                  ? "You have no payments due."
                  : "Everyone’s share is covered."}
          </p>
        </div>
      )}
      {visible.map((g) => (
        <details className="settlement-record" key={g.from}>
          <summary className="transfer-summary">
            <span className="min-w-0 flex-1">
              {g.recipients.map((t) => (
                <TransferRoute
                  key={t.to}
                  transfer={t}
                  me={me}
                  name={name}
                  locked={locked}
                />
              ))}
              {g.recipients.length > 1 && (
                <small className="mt-3 text-center">
                  {g.paid ? "Total" : "Total remaining"} ·{" "}
                  {money(g.paid ? g.total : g.pending)}
                </small>
              )}
            </span>
            <ChevronDown size={16} className="text-muted" />
          </summary>
          <Breakdown
            group={groups.find((group) => group.from === g.from)!}
            expenses={guest && g.from !== me ? [] : expenses}
            name={name}
            locked={locked}
          />
        </details>
      ))}
    </>
  );
}

function Metric({
  incoming,
  amount,
  label,
}: {
  incoming: boolean;
  amount: number;
  label: string;
}) {
  const Icon = incoming ? ArrowDownLeft : ArrowUpRight;
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 text-[13px] text-muted font-medium">
        <span
          className={`grid size-7 shrink-0 place-items-center rounded-full ${incoming ? "bg-emerald-50 text-positive" : "bg-brand-soft text-brand"}`}
        >
          <Icon size={17} />
        </span>
        {label}
      </div>
      <strong className="block mt-2 tracking-tight tabular-nums text-[clamp(18px,4vw,28px)] wrap-anywhere">
        {money(amount)}
      </strong>
    </div>
  );
}

export function Settlements(props: Props) {
  const {
    showDirectBalances: direct,
    me,
    expenses,
    payments,
    guest,
    locked,
    notice,
    finalize,
    months,
    month,
    busy,
  } = props;
  const [review, show] = useState(false);
  const finalizing = useContext(PageActivity) === "finalize";
  const current = months.includes(month);
  const pairs = direct
    ? directSettlements(expenses, guest ? me : undefined)
    : [];
  const mine = (p: (typeof pairs)[number]) =>
    Number(p.from === me || p.to === me);
  pairs.sort((a, b) => mine(b) - mine(a) || b.amount - a.amount);
  const balances = direct
    ? pairs
    : payments.map((t) => ({ ...t, amount: outstanding(t) }));
  const sum = (side: "from" | "to") =>
    balances.reduce((total, t) => total + (t[side] === me ? t.amount : 0), 0);
  const outgoing = sum("from"),
    incoming = sum("to");
  const Status = locked ? LockKeyhole : Clock3;
  return (
    <div className="settlements grid gap-4">
      <Card className="grid gap-5 items-center bg-linear-to-r from-brand-soft/50 via-surface to-surface min-[1080px]:grid-cols-[minmax(0,1.55fr)_minmax(310px,1fr)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <h2>
              {direct
                ? "Your direct balances"
                : locked
                  ? "Your remaining balance"
                  : "Your estimated balance"}
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface border border-line border-solid px-2.5 py-1 text-xs text-muted">
              <Status size={13} />
              {locked ? "Finalized" : "Open"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Metric
              incoming={false}
              amount={outgoing}
              label={direct ? "Outgoing" : "You owe"}
            />
            <Metric
              incoming
              amount={incoming}
              label={direct ? "Incoming" : "You receive"}
            />
          </div>
          {direct && (
            <small className="mt-3">
              Expense shares before payments and credits.
            </small>
          )}
        </div>
        <div className="min-w-0 grid gap-3 border-0 border-t min-[1080px]:border-t-0 min-[1080px]:border-l border-solid border-line pt-4 min-[1080px]:pt-0 min-[1080px]:pl-5">
          <p className="text-[13px] leading-relaxed">
            {!locked
              ? (notice ??
                "Balances can change until the Nest admin finalizes the month.")
              : current
                ? direct
                  ? "Review who to pay first. Your recipient may differ from the original payer."
                  : "Record a payment after you’ve sent the money."
                : "You have no payments to make for this month."}
          </p>
          {finalize && (
            <Button
              disabled={busy}
              loading={finalizing && "Finalizing…"}
              onClick={finalize}
            >
              Finalize month
            </Button>
          )}
          {!!months.length && (
            <Button
              variant={current ? "primary" : "secondary"}
              disabled={busy}
              onClick={() => show(true)}
            >
              <Wallet size={17} />
              {current ? "Record payment" : "Record payment for another month"}
            </Button>
          )}
        </div>
      </Card>
      <div className="grid gap-4 items-start min-[1080px]:grid-cols-[minmax(0,1.55fr)_minmax(310px,1fr)]">
        <Card>
          {direct ? (
            <DirectBreakdown
              pairs={pairs}
              name={props.name}
              guest={guest}
              me={me}
            />
          ) : (
            <TransferList {...props} />
          )}
        </Card>
        <Activity {...props} />
      </div>
      {review && months.length > 0 && (
        <PaymentSheet props={props} close={() => show(false)} />
      )}
    </div>
  );
}
