import { LoadingState } from "./loading.tsx";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { Staff, StaffLink } from "../contracts/staff.ts";
import type { Expense } from "../domain/ledger.ts";
import { methods, statement, period } from "../domain/staff.ts";
import { displayDate } from "../shared/dates.ts";
import { api } from "./api.ts";
import { Sheet } from "./merchants.tsx";
import { Button, Row, Select } from "./ui.tsx";
import { money } from "./money.ts";

export function useStaffList(stay: string, month: string) {
  const [rows, set] = useState<Staff[]>(),
    [error, fail] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    fail(false);
    api({ action: "staffList", stay, month }, controller.signal)
      .then((data) => {
        if (live) set(data);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      controller.abort();
      live = false;
    };
  }, [stay, month, attempt]);
  return { rows, error, reload: () => retry((n) => n + 1) };
}
export function LinkDialog({
  stay,
  expense: e,
  link,
  revision,
  payer,
  canEdit,
  close,
  done,
  suggest,
}: {
  stay: string;
  expense: Expense;
  link?: StaffLink;
  revision: number;
  payer: string;
  canEdit: boolean;
  close: () => void;
  done: () => void;
  suggest?: { staff: string; month: string };
}) {
  const month = period(e.date);
  const { rows, error, reload } = useStaffList(stay, month);
  const [id, select] = useState(link?.staff ?? suggest?.staff ?? ""),
    [salary, setMonth] = useState(link?.period ?? suggest?.month ?? month),
    [method, choose] = useState(link?.method ?? ""),
    [busy, wait] = useState(false),
    [message, warn] = useState("");
  const [unlinking, unlinkMode] = useState(false);
  const person = rows?.find((r) => r.id === id);
  const bill = person && salary ? statement(person, salary) : null;
  const remaining =
    (bill?.pending ?? 0) +
    (link && link.staff === id && link.period === salary ? e.amount : 0);
  const permitted =
    person &&
    bill?.employed &&
    person.start <= e.date &&
    salary <= month &&
    remaining >= e.amount &&
    method;
  async function save(unlink: boolean) {
    if (busy || (!unlink && !permitted)) return;
    unlinkMode(unlink);
    wait(true);
    warn("");
    try {
      await api({
        action: "staffLink",
        stay,
        month,
        expense: e.id,
        revision,
        previous: link
          ? { staff: link.staff, period: link.period, method: link.method }
          : null,
        next: unlink
          ? null
          : {
              staff: id,
              period: salary,
              method: method as StaffLink["method"],
              version: person!.version,
            },
      });
      done();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to change this link.");
      wait(false);
    }
  }
  const title = link ? "Salary payment" : "Link to staff";
  return (
    <Sheet label={title} close={close} busy={busy}>
      <Row>
        <h2>{title}</h2>
        <button
          disabled={busy}
          aria-label="Close salary details"
          onClick={close}
        >
          <X size={18} />
        </button>
      </Row>
      <div className="bg-canvas p-3 rounded-xl text-body my-4 wrap-anywhere">
        <Row>
          <b>{e.title}</b>
          <b>{money(e.amount)}</b>
        </Row>
        <small>
          {payer} paid · {displayDate(e.date)}
        </small>
        {link && (
          <p className="mt-2">
            {link.name} · {link.period.slice(0, 7)} · {link.method}
          </p>
        )}
      </div>
      {canEdit && (
        <div className="grid gap-4">
          {error ? (
            <Button variant="link" onClick={reload}>
              Unable to load staff. Retry
            </Button>
          ) : !rows ? (
            <small>
              <LoadingState>Loading staff…</LoadingState>
            </small>
          ) : !rows.length ? (
            <small>
              Add a profile in Nest Staff before linking this expense.
            </small>
          ) : (
            <>
              <label>
                Staff member
                <Select
                  aria-label="Staff member"
                  value={id}
                  onChange={(event) => select(event.target.value)}
                >
                  <option value="">Choose a person</option>
                  {rows.map((p) => (
                    <option value={p.id} key={p.id} disabled={p.start > e.date}>
                      {p.profile.name} · {p.profile.roles.join(", ")}
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                Salary month
                <input
                  type="month"
                  min={person?.start.slice(0, 7)}
                  max={month.slice(0, 7)}
                  value={salary.slice(0, 7)}
                  onChange={(event) =>
                    setMonth(
                      event.target.value ? event.target.value + "-01" : "",
                    )
                  }
                />
              </label>
              <label>
                Payment method
                <Select
                  aria-label="Payment method"
                  value={method}
                  onChange={(event) => choose(event.target.value)}
                >
                  <option value="">Select method</option>
                  {methods.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </Select>
              </label>
              {person &&
                (bill?.employed ? (
                  <span className="text-body">
                    {remaining < e.amount
                      ? "Expense exceeds the remaining salary of " +
                        money(remaining)
                      : "Remaining after linking · " +
                        money(remaining - e.amount)}
                  </span>
                ) : (
                  <small>
                    Choose a month when this person worked in the Nest.
                  </small>
                ))}
              <small>
                Only the salary balance changes. The original expense and
                settlements stay the same.
              </small>
              <Button
                disabled={
                  busy ||
                  !permitted ||
                  !!(
                    link &&
                    link.staff === id &&
                    link.period === salary &&
                    link.method === method
                  )
                }
                loading={busy && !unlinking && "Linking…"}
                onClick={() => save(false)}
              >
                {link ? "Update link" : "Link expense"}
              </Button>
            </>
          )}
          {link && (
            <Button
              variant="remove"
              loading={busy && unlinking && "Unlinking…"}
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    "Unlink this payment and restore the salary balance? The expense will stay in Expenses.",
                  )
                )
                  void save(true);
              }}
            >
              Unlink expense
            </Button>
          )}
          {message && <p role="alert">{message}</p>}
        </div>
      )}
    </Sheet>
  );
}
