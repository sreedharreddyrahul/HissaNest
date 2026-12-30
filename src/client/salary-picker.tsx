import { LoadingState } from "./loading.tsx";
import { api } from "./api.ts";
import { useState } from "react";
import { X, Plus } from "lucide-react";
import type { Nest, View } from "../contracts/nest.ts";
import type { StaffRequest } from "../contracts/staff.ts";
import { statement } from "../domain/staff.ts";
import { Sheet } from "./merchants.tsx";
import { PaymentForm, StaffForm } from "./staff-forms.tsx";
import { useStaffList } from "./staff-link.tsx";
import { Avatar, Button, Row } from "./ui.tsx";
import { money } from "./money.ts";

export function SalaryPicker({
  nest,
  ledger,
  month,
  close,
  done,
}: {
  nest: Nest;
  ledger: View;
  month: string;
  close: () => void;
  done: () => void;
}) {
  const { rows, error, reload } = useStaffList(nest.id, month);
  const [id, choose] = useState(""),
    [adding, add] = useState(false),
    [salary, setMonth] = useState(month),
    [busy, wait] = useState(false),
    [message, warn] = useState("");
  const person = rows?.find((r) => r.id === id);
  async function submit(b: StaffRequest) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      await api(b);
      if (b.action === "staffAdd") {
        add(false);
        reload();
      } else done();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to save changes.");
    } finally {
      wait(false);
    }
  }
  const title = adding ? "Add staff" : "Staff salary";
  return (
    <Sheet label={title} close={close} busy={busy}>
      <Row>
        <h2>{title}</h2>
        <button aria-label="Close staff salary" disabled={busy} onClick={close}>
          <X size={18} />
        </button>
      </Row>
      <fieldset className="grid gap-4 p-0 border-0 min-w-0 m-0" disabled={busy}>
        {error ? (
          <Button variant="link" onClick={reload}>
            Unable to load staff. Retry
          </Button>
        ) : adding ? (
          <StaffForm stay={nest.id} submit={submit} />
        ) : person ? (
          <>
            <b className="wrap-anywhere">
              {person.profile.name} · {salary.slice(0, 7)}
            </b>
            <PaymentForm
              person={person}
              nest={nest}
              ledger={ledger}
              month={salary}
              paymentMonth={month}
              submit={submit}
              linked={done}
            />
          </>
        ) : (
          <>
            <label>
              Salary month
              <input
                type="month"
                value={salary.slice(0, 7)}
                required
                min="2000-01"
                max={month.slice(0, 7)}
                onChange={(e) =>
                  setMonth(e.target.value ? e.target.value + "-01" : "")
                }
              />
            </label>
            {!rows ? (
              <small>
                <LoadingState>Loading staff…</LoadingState>
              </small>
            ) : !salary || salary > month ? (
              <small>Select a salary month up to {month.slice(0, 7)}.</small>
            ) : (
              <>
                {rows.map((p) => {
                  const bill = statement(p, salary);
                  return (
                    <button
                      key={p.id}
                      className="w-full rounded-xl border border-solid border-line p-3 gap-3 text-left hover:bg-brand-soft disabled:opacity-60"
                      disabled={!bill.employed || !bill.pending}
                      onClick={() => choose(p.id)}
                    >
                      <Avatar
                        name={p.profile.name}
                        src={
                          p.photo
                            ? "data:image/webp;base64," + p.photo
                            : undefined
                        }
                      />
                      <span className="grow min-w-0 wrap-anywhere">
                        {p.profile.name}
                        <small>{p.profile.roles.join(" · ")}</small>
                      </span>
                      <span className="text-right text-body">
                        {bill.employed && money(bill.salary)}
                        <small>
                          {!bill.employed
                            ? "Outside period"
                            : bill.pending
                              ? money(bill.pending) + " pending"
                              : "Paid"}
                        </small>
                      </span>
                    </button>
                  );
                })}
                {!rows.length && (
                  <small>
                    {nest.isAdmin
                      ? "Add a staff profile to record a salary."
                      : "Ask your Nest admin to add a staff profile first."}
                  </small>
                )}
                {nest.isAdmin && (
                  <Button variant="secondary" onClick={() => add(true)}>
                    <Plus size={16} />
                    Add staff
                  </Button>
                )}
              </>
            )}
          </>
        )}
        {(adding || person) && (
          <Button
            variant="link"
            onClick={() => {
              add(false);
              choose("");
              warn("");
            }}
          >
            Back to staff
          </Button>
        )}
        {message && <p role="alert">{message}</p>}
      </fieldset>
    </Sheet>
  );
}
