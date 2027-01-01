import { SplitEditor, useSplit } from "./split-editor.tsx";
import { RequestFailure } from "./availability.ts";
import { useState, useEffect, useRef } from "react";
import {
  Zap,
  Flame,
  Building2,
  KeyRound,
  Wifi,
  Droplets,
  ReceiptText,
  Plus,
  X,
  CheckCircle2,
} from "lucide-react";
import { providers, type BillKind } from "../shared/bill-providers.ts";
import {
  type Bill,
  type BillRequest,
  type Schedule,
} from "../contracts/bills.ts";
import type { Nest, Result, View } from "../contracts/nest.ts";
import { categories, indiaToday } from "../domain/ledger.ts";
import { period } from "../domain/staff.ts";
import { displayDate } from "../shared/dates.ts";
import { api } from "./api.ts";
import { money } from "./money.ts";
import { Button, Card, Row, Select, Segments, EmptyState } from "./ui.tsx";
import { Sheet } from "./merchants.tsx";
import { ListSkeleton } from "./skeletons.tsx";

const icons = {
  ELECTRICITY: Zap,
  PIPED_GAS: Flame,
  SOCIETY_MAINTENANCE: Building2,
  RENT: KeyRound,
  WIFI: Wifi,
  WATER: Droplets,
  CUSTOM_BILL: ReceiptText,
};
const intervals = {
  1: "Monthly",
  2: "Every 2 months",
  3: "Quarterly",
  6: "Half-yearly",
  12: "Yearly",
};
const brands: Record<string, string> = {
  bescom: "BESCOM",
  mescom: "MESCOM",
  hescom: "HESCOM",
  gescom: "GESCOM",
  "cesc-mysuru": "CESC Mysuru",
  "airtel-wi-fi": "Airtel Wi-Fi",
  jiofiber: "JioFiber",
  "act-fibernet": "ACT Fibernet",
};
const references = {
  ELECTRICITY: "Account ID",
  PIPED_GAS: "Consumer number",
  WATER: "Connection number",
  RENT: "Property reference",
  WIFI: "Customer ID",
  SOCIETY_MAINTENANCE: "Unit number",
  CUSTOM_BILL: "Reference",
};
export const mask = (s: string) =>
  s
    ? " · ••••" + s.slice(-Math.min(4, Math.floor(s.length / 2)) || s.length)
    : "";
export const dueLabel = (due: string) =>
  due < indiaToday()
    ? "Overdue since " + displayDate(due)
    : due === indiaToday()
      ? "Due today"
      : "Due " + displayDate(due);
const price = (amount: number | null) =>
  amount ? money(amount) : "Amount pending";
const label = (date: string) =>
  new Date(date).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const nextMonth = () => {
  const d = new Date(period(indiaToday()));
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
};
export function inBillingWindow(o: Bill, month: string) {
  const today = indiaToday();
  return (
    o.period === month ||
    (period(today) === month &&
      (o.due < nextMonth() ||
        Date.parse(o.due) <= Date.parse(today) + 3 * 86400000))
  );
}
type Dialog =
  | { mode: "Add bill" }
  | { mode: "Edit schedule"; schedule: Schedule }
  | {
      mode: "Invoice details" | "Review payment" | "Payment details";
      row: Bill;
    };
type Target = Pick<Bill, "bill" | "period">;
export function useBills(
  nest: Nest,
  enabled: boolean,
  month: string,
  refresh: () => Promise<void>,
) {
  const [data, set] = useState<Result<"billList">>(),
    [dialog, open] = useState<Dialog>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [attempt, retry] = useState(0),
    [failed, warn] = useState(false),
    [focusVersion, bumpFocus] = useState(0);
  const focusRef = useRef<Target | undefined>(undefined);
  const lastFocusRef = useRef(0);
  const stay = nest.id;
  useEffect(() => {
    if (!enabled && !focusRef.current) {
      set(undefined);
      open(undefined);
      return;
    }
    let controller: AbortController | undefined;
    let seq = 0;
    const load = () => {
      controller?.abort();
      controller = new AbortController();
      const request = ++seq;
      warn(false);
      api({ action: "billList", stay }, controller.signal)
        .then((value) => {
          if (request !== seq) return;
          set(value);
          const target = focusRef.current;
          if (target) {
            focusRef.current = undefined;
            const row = value.rows.find(
              (r) => r.bill === target.bill && r.period === target.period,
            );
            if (row) inspect(row);
          }
        })
        .catch(() => {
          if (request === seq) warn(true);
        });
    };
    const onChanged = () => load();
    const onFocus = () => {
      if (document.hidden || Date.now() - lastFocusRef.current < 30000) return;
      lastFocusRef.current = Date.now();
      load();
    };
    lastFocusRef.current = Date.now();
    load();
    window.addEventListener("nest-alerts-changed", onChanged);
    window.addEventListener("focus", onFocus);
    return () => {
      seq++;
      controller?.abort();
      window.removeEventListener("nest-alerts-changed", onChanged);
      window.removeEventListener("focus", onFocus);
    };
  }, [stay, enabled, attempt, focusVersion]);
  function inspect(row: Bill) {
    show({
      mode: row.payment
        ? "Payment details"
        : row.amount
          ? "Review payment"
          : "Invoice details",
      row,
    });
  }
  const [stale, block] = useState(false);
  function show(d?: Dialog) {
    block(false);
    fail("");
    open(d);
  }
  async function save(b: BillRequest) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      await api(b);
      show();
      if (
        b.action === "billPay" ||
        b.action === "billLink" ||
        b.action === "billUnlink"
      )
        await refresh();
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 422) {
        const schedule = b.action === "billAdd" || b.action === "billEdit";
        block(!schedule);
        fail(
          schedule
            ? "This bill already has an active schedule. Check Schedules or enter a different account."
            : "This account is already paid for that billing period. Check Paid for the existing expense.",
        );
      } else if (
        e instanceof RequestFailure &&
        e.status === 409 &&
        (b.action === "billPay" ||
          b.action === "billLink" ||
          b.action === "billUnlink")
      ) {
        block(true);
        fail(
          "The bill or expenses changed. Close this window and review the latest details before continuing.",
        );
      } else fail(e instanceof Error ? e.message : "Unable to save this bill.");
      retry((n) => n + 1);
    } finally {
      wait(false);
    }
  }
  return {
    nest,
    month,
    rows: data?.rows ?? [],
    schedules: data?.schedules ?? [],
    loading: !data,
    dialog,
    stale,
    show,
    select: (target?: Target) => {
      focusRef.current = target;
      if (target) bumpFocus((n) => n + 1);
    },
    inspect,
    busy,
    save,
    error,
    failed,
    reload: () => retry((n) => n + 1),
  };
}
export type Bills = ReturnType<typeof useBills>;
export function BillsPage({
  model: m,
  back,
}: {
  model: Bills;
  back: () => void;
}) {
  const [tab, change] = useState<"Open" | "Overdue" | "Paid" | "Schedules">(
    "Open",
  );
  const today = indiaToday();
  const rows = m.rows.filter((o) =>
    tab === "Paid"
      ? o.payment && o.period === m.month
      : !o.payment &&
        inBillingWindow(o, m.month) &&
        (tab !== "Overdue" || o.due < today),
  );
  return (
    <div className="grid gap-4 content-arrival">
      <Row className="flex-wrap">
        <Button variant="link" className="min-[901px]:hidden!" onClick={back}>
          ← Expenses
        </Button>
        <Segments
          label="Bill status"
          options={["Open", "Overdue", "Paid", "Schedules"] as const}
          value={tab}
          onChange={change}
        />
        {m.nest.isAdmin && (
          <Button onClick={() => m.show({ mode: "Add bill" })}>
            <Plus size={17} />
            Add bill
          </Button>
        )}
      </Row>
      {m.failed ? (
        <Button variant="secondary" onClick={m.reload}>
          Couldn’t load bills · Retry
        </Button>
      ) : m.loading ? (
        <ListSkeleton label="Loading recurring bills" />
      ) : tab === "Schedules" ? (
        m.schedules.length ? (
          m.schedules.map((s) => (
            <Card key={s.bill}>
              <Row className="flex-wrap">
                <div className="grid gap-1 wrap-anywhere">
                  <strong>
                    {s.profile.name}
                    {mask(s.profile.account)}
                  </strong>
                  <small>
                    {intervals[s.profile.interval]} ·{" "}
                    {s.profile.amount
                      ? money(s.profile.amount)
                      : "Variable amount"}{" "}
                    · From {displayDate(s.profile.first)}
                  </small>
                </div>
                {m.nest.isAdmin && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      m.show({ mode: "Edit schedule", schedule: s })
                    }
                  >
                    Manage
                  </Button>
                )}
              </Row>
            </Card>
          ))
        ) : (
          <EmptyState>No schedules yet</EmptyState>
        )
      ) : rows.length ? (
        <Card className="divide-y divide-line py-1!">
          {rows.map((o) => {
            const Icon = icons[o.profile.kind],
              late = !o.payment && o.due < today;
            return (
              <div
                className="flex items-center gap-3 flex-wrap py-5"
                key={o.bill + o.period}
              >
                <span className="grid place-items-center rounded-xl size-11 text-brand bg-brand-soft">
                  <Icon size={21} />
                </span>
                <div className="grid gap-1 flex-1 min-w-36 wrap-anywhere">
                  <strong>{o.profile.name}</strong>
                  <span className="text-muted text-[13px]">
                    {label(o.period)} ·{" "}
                    {brands[o.profile.merchant] ?? categories[o.profile.kind]}
                    {mask(o.profile.account)}
                  </span>
                  <span
                    className={
                      late
                        ? "text-negative text-[13px]"
                        : "text-muted text-[13px]"
                    }
                  >
                    {o.payment
                      ? "Paid by " +
                        o.payment.name +
                        " · " +
                        displayDate(o.payment.date)
                      : dueLabel(o.due)}
                  </span>
                </div>
                <div className="grid justify-items-end gap-1 ml-auto">
                  <strong>{price(o.amount)}</strong>
                  <Button variant="link" onClick={() => m.inspect(o)}>
                    {o.payment ? (
                      <>
                        <CheckCircle2 size={15} />
                        Paid
                      </>
                    ) : o.amount ? (
                      "Mark as paid"
                    ) : (
                      "Enter bill"
                    )}
                  </Button>
                </div>
              </div>
            );
          })}
        </Card>
      ) : (
        <Card>
          <EmptyState>
            <ReceiptText className="text-brand mb-3" />
            <strong>
              No {tab.toLowerCase()} bills for {label(m.month)}
            </strong>
            <p>
              {!m.schedules.length
                ? m.nest.isAdmin
                  ? "Add your first bill to start tracking due dates."
                  : "Your Nest admin can set up recurring bills."
                : "Choose another month or check Schedules."}
            </p>
          </EmptyState>
        </Card>
      )}
    </div>
  );
}
function Amount({
  value,
  required = false,
}: {
  value?: number | null;
  required?: boolean;
}) {
  return (
    <label>
      Amount (₹){!required && " · leave blank for variable bills"}
      <input
        name="amount"
        type="number"
        step="0.01"
        min="0.01"
        max="1000000"
        required={required}
        defaultValue={value ? value / 100 : ""}
      />
    </label>
  );
}
const amount = (f: FormData) =>
  Math.round(Number(f.get("amount")) * 100) || null;
function ScheduleForm({
  model: m,
  schedule: s,
}: {
  model: Bills;
  schedule?: Schedule;
}) {
  const [kind, pick] = useState<BillKind | undefined>(s?.profile.kind),
    stay = m.nest.id;
  const [merchant, selectMerchant] = useState(s?.profile.merchant);
  if (!kind)
    return (
      <div className="grid grid-cols-2 gap-3">
        {(Object.keys(icons) as BillKind[]).map((k) => {
          const Icon = icons[k];
          return (
            <button
              key={k}
              className="grid justify-items-center text-center text-body gap-2 rounded-xl p-4 border border-line hover:bg-brand-soft"
              onClick={() => {
                pick(k);
                selectMerchant(providers[k][0]);
              }}
            >
              <Icon className="text-brand" />
              {categories[k]}
            </button>
          );
        })}
      </div>
    );
  const p = s?.profile;
  return (
    <form
      className="grid gap-3 p-0!"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const profile = {
          kind,
          merchant: String(f.get("merchant")),
          name: String(f.get("name")),
          first: String(f.get("first")),
          interval: Number(f.get("interval")) as keyof typeof intervals,
          amount: amount(f),
          account: String(f.get("account")),
          notes: String(f.get("notes")),
        };
        void m.save(
          s
            ? {
                action: "billEdit",
                stay,
                bill: s.bill,
                version: s.version,
                profile,
              }
            : { action: "billAdd", stay, profile },
        );
      }}
    >
      {!p && (
        <Button variant="link" type="button" onClick={() => pick(undefined)}>
          ← Change type
        </Button>
      )}
      <label>
        {kind === "ELECTRICITY" ? "Electricity provider" : "Expense provider"}
        <Select
          name="merchant"
          value={merchant}
          onChange={(e) => selectMerchant(e.target.value)}
        >
          {providers[kind].map((id) => (
            <option key={id} value={id}>
              {id === "electricity"
                ? "Others"
                : (brands[id] ?? categories[kind])}
            </option>
          ))}
        </Select>
      </label>
      <label>
        {merchant === "electricity"
          ? "Provider name"
          : kind === "ELECTRICITY"
            ? "Bill name"
            : "Bill name or provider"}
        <input
          required
          name="name"
          maxLength={60}
          key={merchant === "electricity" ? "other" : "named"}
          pattern=".*\S.*"
          placeholder={
            merchant === "electricity" ? "Enter provider name" : undefined
          }
          defaultValue={
            merchant === "electricity"
              ? p?.merchant === "electricity"
                ? p.name
                : ""
              : (p?.name ?? categories[kind])
          }
        />
      </label>
      <label>
        {references[kind]}
        {kind === "ELECTRICITY" ? " · required" : " · optional"}
        <input
          name="account"
          required={kind === "ELECTRICITY"}
          pattern={kind === "ELECTRICITY" ? ".*\\S.*" : undefined}
          title={
            kind === "ELECTRICITY"
              ? "Enter your electricity account ID"
              : undefined
          }
          maxLength={64}
          defaultValue={p?.account}
        />
      </label>
      <Amount value={p?.amount} />
      <label>
        Repeats
        <Select name="interval" defaultValue={p?.interval}>
          {Object.entries(intervals).map(([n, l]) => (
            <option key={n} value={n}>
              {l}
            </option>
          ))}
        </Select>
      </label>
      <label>
        {s ? "Next due date" : "First due date"}
        <input
          name="first"
          required
          type="date"
          min={s ? nextMonth() : "2000-01-01"}
          max="2099-12-31"
          defaultValue={
            p ? (p.first >= nextMonth() ? p.first : "") : indiaToday()
          }
        />
      </label>
      <label>
        Notes · optional
        <input name="notes" maxLength={300} defaultValue={p?.notes} />
      </label>
      {s && (
        <small>
          Changes apply from the next due date. Current, paid and manually
          updated invoices stay on file.
        </small>
      )}
      <Button loading={m.busy ? "Saving" : undefined}>Save schedule</Button>
      {s && (
        <Button
          variant="remove"
          type="button"
          onClick={() =>
            confirm(
              "Stop future bills? Current and previously recorded invoices will remain.",
            ) &&
            void m.save({
              action: "billArchive",
              stay,
              bill: s.bill,
              version: s.version,
            })
          }
        >
          Archive schedule
        </Button>
      )}
    </form>
  );
}
export function BillDialog({ model: m }: { model: Bills }) {
  const d = m.dialog;
  if (!d) return null;
  return (
    <Sheet label={d.mode} busy={m.busy} close={() => m.show()}>
      <Row>
        <h2>{d.mode}</h2>
        <button disabled={m.busy} aria-label="Close" onClick={() => m.show()}>
          <X size={19} />
        </button>
      </Row>
      {m.error && <p role="alert">{m.error}</p>}
      <fieldset
        disabled={m.busy || m.stale}
        className="border-0 m-0 p-0 min-w-0"
      >
        {"row" in d ? (
          <Invoice model={m} row={d.row} edit={d.mode === "Invoice details"} />
        ) : (
          <ScheduleForm
            model={m}
            schedule={"schedule" in d ? d.schedule : undefined}
          />
        )}
      </fieldset>
    </Sheet>
  );
}
function Invoice({
  model: m,
  row: o,
  edit,
}: {
  model: Bills;
  row: Bill;
  edit: boolean;
}) {
  const [reveal, toggle] = useState(false),
    p = o.profile;
  const target = {
    stay: m.nest.id,
    bill: o.bill,
    period: o.period,
    version: o.version,
    scheduleVersion: o.scheduleVersion,
  };
  return (
    <div className="grid gap-4 text-body">
      <div className="p-4 grid gap-1 bg-canvas rounded-xl wrap-anywhere">
        <strong>
          {p.name} · {label(o.period)}
        </strong>
        <span>
          {brands[p.merchant] ?? categories[p.kind]}
          {p.account && (
            <button className="ml-2 text-brand" onClick={() => toggle(!reveal)}>
              {reveal ? p.account + " · Hide" : mask(p.account) + " · Show"}
            </button>
          )}
        </span>
        {p.notes && <span>{p.notes}</span>}
        {!edit && (
          <>
            <span>
              {o.number && "No. " + o.number + " · "}
              {o.issued && "Issued " + displayDate(o.issued) + " · "}Due{" "}
              {displayDate(o.due)}
            </span>
            <strong className="text-xl">{price(o.amount)}</strong>
          </>
        )}
      </div>
      {edit ? (
        <form
          className="grid gap-3 p-0!"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void m.save({
              action: "billInvoice",
              ...target,
              number: String(f.get("number")),
              issued: String(f.get("issued")) || null,
              due: String(f.get("due")),
              amount: amount(f),
            });
          }}
        >
          <label>
            Bill number · optional
            <input name="number" defaultValue={o.number} maxLength={64} />
          </label>
          <label>
            Invoice date · optional
            <input
              type="date"
              name="issued"
              max={indiaToday()}
              defaultValue={o.issued ?? ""}
            />
          </label>
          <label>
            Due date
            <input required type="date" name="due" defaultValue={o.due} />
          </label>
          <Amount value={o.amount} required />
          <Button loading={m.busy ? "Saving" : undefined}>Save invoice</Button>
        </form>
      ) : o.payment ? (
        <>
          <strong>
            Paid by {o.payment.name} on {displayDate(o.payment.date)}
          </strong>
          {(m.nest.isAdmin || o.payment.payer === m.nest.me) && (
            <Button
              variant="remove"
              onClick={() => {
                if (
                  o.payment &&
                  confirm(
                    "Reopen this bill? The expense will stay in Expenses.",
                  )
                )
                  void m.save({
                    action: "billUnlink",
                    ...target,
                    month: period(o.payment.date),
                    expense: o.payment.expense,
                  });
              }}
            >
              Unlink expense
            </Button>
          )}
        </>
      ) : (
        <>
          <Button
            variant="link"
            onClick={() => m.show({ mode: "Invoice details", row: o })}
          >
            Edit invoice details
          </Button>
          <Review model={m} row={o} />
        </>
      )}
    </div>
  );
}
function Review({ model: m, row: o }: { model: Bills; row: Bill }) {
  const today = indiaToday(),
    [date, change] = useState(today),
    [view, set] = useState<View>(),
    [failed, warn] = useState(false);
  const month = period(date),
    stay = m.nest.id;
  useEffect(() => {
    const c = new AbortController();
    set(undefined);
    warn(false);
    if (month.length === 10)
      api({ action: "read", stay, month }, c.signal)
        .then((v) => {
          if (!c.signal.aborted) set(v);
        })
        .catch(() => {
          if (!c.signal.aborted) warn(true);
        });
    return () => c.abort();
  }, [month, stay]);
  const members =
    view?.members.filter(
      (r) =>
        r.role !== "GUEST" &&
        r.start <= date &&
        (!r.end || r.end >= date) &&
        (!r.end || r.linked),
    ) ?? [];
  const participants = members.map((r) => r.id),
    editor = useSplit(o.amount!, participants);
  const target = {
    stay,
    month,
    bill: o.bill,
    period: o.period,
    version: o.version,
    scheduleVersion: o.scheduleVersion,
    revision: view?.revision ?? 0,
  };
  const matches =
    view?.expenses.filter(
      (e) =>
        e.amount === o.amount &&
        e.merchant?.id === o.profile.merchant &&
        !m.rows.some((r) => r.payment?.expense === e.id),
    ) ?? [];
  return (
    <>
      <label>
        Payment date
        <input
          type="date"
          value={date}
          min="2000-01-01"
          max={today}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {!date || date > today || date < "2000-01-01" ? (
        <small>Choose a valid payment date.</small>
      ) : failed ? (
        <span role="alert">Unable to load expenses for this month.</span>
      ) : !view ? (
        <ListSkeleton label="Checking payments" />
      ) : (
        <>
          {matches.length > 0 && (
            <div className="grid gap-2 bg-brand-soft p-3 rounded-xl">
              <strong>Possible matches in {label(month)}</strong>
              {matches.map((e) => (
                <div key={e.id}>
                  {e.title} · {displayDate(e.date)} ·{" "}
                  {view.members.find((r) => r.id === e.payer)?.name}
                  {(m.nest.isAdmin || e.payer === m.nest.me) && (
                    <Button
                      variant="link"
                      onClick={() => {
                        if (
                          confirm(
                            "Link this existing payment without changing the expense?",
                          )
                        )
                          void m.save({
                            action: "billLink",
                            ...target,
                            expense: e.id,
                          });
                      }}
                    >
                      Link existing expense
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {!matches.length && (
            <small>To link an existing expense, choose its payment date.</small>
          )}
          {view.locked ? (
            <p>This month is finalized.</p>
          ) : !participants.includes(m.nest.me) ? (
            <p>You weren’t a resident on this date.</p>
          ) : (
            <>
              <SplitEditor model={editor} me={m.nest.me} members={members} />
              <small>
                Confirm only if you’ve already paid the full bill. No money will
                be transferred.
              </small>
              <Button
                disabled={!!editor.error}
                loading={m.busy ? "Recording" : undefined}
                onClick={() => {
                  if (
                    !matches.length ||
                    confirm("A similar expense exists. Create another expense?")
                  )
                    void m.save({
                      action: "billPay",
                      ...target,
                      date,
                      participants,
                      split: editor.split,
                      amount: o.amount!,
                    });
                }}
              >
                Confirm payment · {money(o.amount!)}
              </Button>
            </>
          )}
        </>
      )}
    </>
  );
}
