import { SplitEditor, useSplit } from "./split-editor.tsx";
import { useContext } from "react";
import { SheetBusy } from "./loading.tsx";
import { LinkDialog } from "./staff-link.tsx";
import type { StaffLink } from "../contracts/staff.ts";
import { staffKind, lastDay, type Expense } from "../domain/ledger.ts";
import { useState } from "react";
import { Button, Row, Select } from "./ui.tsx";
import { api } from "./api.ts";
import { money } from "./money.ts";
import { PhoneField } from "./emergency-contact.tsx";
import { thumbnail } from "./profile-photo.tsx";
import { contactPhone, phoneParts } from "../shared/contact-phone.ts";
import { methods, statement, period } from "../domain/staff.ts";
import {
  type Staff,
  type StaffRequest,
  type Profile,
} from "../contracts/staff.ts";
import { indiaToday } from "../domain/ledger.ts";
import type { Nest, View } from "../contracts/nest.ts";
import { displayDate } from "../shared/dates.ts";

export const week = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const roles = [
  "Cooking",
  "Cleaning",
  "Dishwashing",
  "Laundry",
  "Driving",
  "Gardening",
  "Security",
  "Caregiving",
];
type Submit = (b: StaffRequest) => Promise<void>;
const amount = (s: FormDataEntryValue | null) => Math.round(Number(s) * 100);
function Amount({
  label,
  name = "amount",
  value,
  max = 100000000,
  optional = false,
}: {
  label: string;
  name?: string;
  value?: number;
  max?: number;
  optional?: boolean;
}) {
  return (
    <label>
      {label} (₹)
      <input
        type="number"
        inputMode="decimal"
        required={!optional}
        name={name}
        step="0.01"
        min="0.01"
        max={max / 100}
        defaultValue={value === undefined ? "" : value / 100}
      />
    </label>
  );
}
function Method({ value }: { value: Profile["method"] }) {
  return (
    <label>
      Payment method
      <Select name="method" defaultValue={value}>
        {methods.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </Select>
    </label>
  );
}
function toggle<T>(a: T[], item: T) {
  return a.includes(item) ? a.filter((x) => x !== item) : [...a, item];
}
const chip =
  "rounded-lg py-2 px-3 bg-canvas text-muted text-body aria-pressed:bg-brand-soft aria-pressed:text-brand aria-pressed:ring-1 ring-brand";
export function StaffForm({
  stay,
  person,
  submit,
}: {
  stay: string;
  person?: Staff;
  submit: Submit;
}) {
  const saving = useContext(SheetBusy);
  const f = person?.profile;
  const [selected, select] = useState(
      f?.roles.filter((r) => roles.includes(r)) ?? [],
    ),
    [days, mark] = useState(f?.days ?? []),
    [error, warn] = useState("");
  const [number, updateNumber] = useState(() => phoneParts(f?.phone ?? "")),
    [checked, check] = useState(false);
  const [photo, setPhoto] = useState<string | null>(),
    [processing, wait] = useState(false);
  const phone = number.digits.trim()
    ? contactPhone(number.digits, number.country)
    : "";
  const src =
    photo === null
      ? undefined
      : photo
        ? "data:image/jpeg;base64," + photo
        : person?.photo
          ? "data:image/webp;base64," + person.photo
          : undefined;
  return (
    <form
      className="p-0"
      onSubmit={async (e) => {
        e.preventDefault();
        warn("");
        const form = new FormData(e.currentTarget),
          text = (k: string) => String(form.get(k) ?? "").trim();
        const duties = [
          ...new Set([
            ...selected,
            ...text("custom")
              .split(",")
              .map((r) => r.trim())
              .filter(Boolean),
          ]),
        ];
        if (
          !text("name") ||
          !duties.length ||
          duties.length > 12 ||
          duties.some((d) => d.length > 32)
        )
          return warn("Enter a name and 1–12 roles, each up to 32 characters.");
        if (phone === undefined) {
          check(true);
          return;
        }
        const profile = {
          name: text("name"),
          phone,
          roles: duties,
          days: [...days].sort(),
          hours: text("hours"),
          notes: text("notes"),
          due: Number(form.get("due")),
          method: text("method") as Profile["method"],
        };
        if (person)
          await submit({
            action: "staffEdit",
            stay,
            staff: person.id,
            version: person.version,
            profile,
            photo,
          });
        else
          await submit({
            action: "staffAdd",
            stay,
            profile,
            photo,
            start: text("start"),
            amount: amount(form.get("amount")),
            first: amount(form.get("first")) || undefined,
          });
      }}
    >
      <label>
        Full name
        <input name="name" defaultValue={f?.name} required maxLength={60} />
      </label>
      <PhoneField
        number={number}
        updateNumber={updateNumber}
        checkPhone={check}
        invalid={checked && phone === undefined}
        required={false}
      />
      <div>
        <span className="text-body font-medium">
          Roles · select all that apply
        </span>
        <div className="flex gap-2 flex-wrap mt-2">
          {roles.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={selected.includes(r)}
              className={chip}
              onClick={() => select(toggle(selected, r))}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
      <label>
        Other roles
        <input
          name="custom"
          maxLength={200}
          placeholder="Separate roles with commas"
          defaultValue={f?.roles.filter((r) => !roles.includes(r)).join(", ")}
        />
      </label>
      {!person && (
        <>
          <label>
            Joining date
            <input
              name="start"
              type="date"
              min="2000-01-01"
              max={indiaToday()}
              required
              defaultValue={indiaToday()}
            />
          </label>
          <Amount label="Combined monthly salary" />
          <Amount label="First month only · optional" name="first" optional />
          <small>
            Leave blank for the full salary. The Nest shares one salary across
            all roles.
          </small>
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label>
          Due day
          <input
            type="number"
            min={1}
            max={31}
            name="due"
            defaultValue={f?.due ?? 5}
            required
          />
        </label>
        <Method value={f?.method ?? "UPI"} />
      </div>
      <small>For shorter months, the last day is used.</small>
      <div>
        <span className="text-body">Working days · optional</span>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {week.map((d, i) => (
            <button
              key={d}
              type="button"
              className={chip}
              aria-pressed={days.includes(i)}
              onClick={() => mark(toggle(days, i))}
            >
              {d}
            </button>
          ))}
        </div>
      </div>
      <label>
        Working hours
        <input
          name="hours"
          defaultValue={f?.hours}
          placeholder="e.g. 8–10 am"
          maxLength={64}
        />
      </label>
      <label>
        Notes
        <input name="notes" maxLength={300} defaultValue={f?.notes} />
      </label>
      <label>
        Photo · optional
        <input
          type="file"
          disabled={processing}
          accept="image/png,image/jpeg,image/webp"
          onChange={async (e) => {
            const image = e.target.files?.[0];
            if (!image) return;
            warn("");
            wait(true);
            try {
              setPhoto(await thumbnail(image));
            } catch (err) {
              warn((err as Error).message);
            } finally {
              wait(false);
            }
          }}
        />
      </label>
      {src && (
        <Row>
          <img src={src} alt="Staff preview" className="size-12 rounded-full" />
          <Button type="button" variant="remove" onClick={() => setPhoto(null)}>
            Remove photo
          </Button>
        </Row>
      )}
      <small>
        Visible to this Nest’s residents. Ask permission before adding a phone
        number or photo.
      </small>
      {error && <p role="alert">{error}</p>}
      <Button
        loading={processing ? "Preparing…" : saving && "Saving…"}
        disabled={processing}
      >
        {person ? "Save changes" : "Save staff"}
      </Button>
    </form>
  );
}

export function SalaryForm({
  stay,
  person,
  archive,
  submit,
}: {
  stay: string;
  person: Staff;
  archive: boolean;
  submit: Submit;
}) {
  const saving = useContext(SheetBusy);
  const today = indiaToday(),
    start = [today, person.start].sort()[1].slice(0, 7);
  return (
    <form
      className="p-0"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const key = { stay, staff: person.id, version: person.version };
        if (archive)
          void submit({
            ...key,
            action: "staffArchive",
            end: String(form.get("end")),
            final: amount(form.get("amount")) || undefined,
          });
        else
          void submit({
            ...key,
            action: "staffRevise",
            month: String(form.get("month")) + "-01",
            amount: amount(form.get("amount")),
          });
      }}
    >
      {archive ? (
        <>
          <label>
            Last working date
            <input
              type="date"
              min={person.start}
              max={today}
              defaultValue={today}
              name="end"
              required
            />
          </label>
          <Amount label="Final month only · optional" optional />
          <small>
            Leave blank to keep the scheduled salary. Future salaries stop after
            this month. Payment history stays available.
          </small>
          <Button loading={saving && "Saving…"}>Mark inactive</Button>
        </>
      ) : (
        <>
          <label>
            Effective month
            <input
              type="month"
              min={start}
              max="2099-12"
              name="month"
              defaultValue={start}
              required
            />
          </label>
          <Amount label="New monthly salary" />
          <small>
            Applies until the next revision. A first-month adjustment still
            takes priority.
          </small>
          <Button loading={saving && "Saving…"}>Save revision</Button>
        </>
      )}
    </form>
  );
}

export function PaymentForm({
  person,
  nest,
  month,
  ledger,
  paymentMonth,
  linked,
  submit,
}: {
  person: Staff;
  nest: Nest;
  month: string;
  ledger: View;
  paymentMonth?: string;
  linked: () => void;
  submit: Submit;
}) {
  const saving = useContext(SheetBusy);
  const { pending, paid, salary } = statement(person, month);
  const [error, warn] = useState(""),
    [loading, wait] = useState(false);
  const [review, show] =
    useState<Extract<StaffRequest, { action: "staffPay" }>>();
  const today = indiaToday();
  const latest =
    paymentMonth && lastDay(paymentMonth) < today
      ? lastDay(paymentMonth)
      : today;
  const earliest = [person.start, month, paymentMonth ?? month].sort()[2];
  const [matches, setMatches] = useState<
    { expense: Expense; link?: StaffLink }[]
  >([]);
  const [inspect, view] = useState<(typeof matches)[number]>();
  const editor = useSplit(review?.amount ?? 0, review?.participants ?? []);
  const [roster, setRoster] = useState<View["members"]>([]);
  return (
    <>
      <div
        className={
          review ? "hidden" : "bg-canvas rounded-xl p-4 text-body grid gap-2"
        }
      >
        <Row>
          <span>Salary</span>
          <b>{money(salary)}</b>
        </Row>
        <Row>
          <span>Already paid</span>
          <span>{money(paid)}</span>
        </Row>
        <Row>
          <span>Remaining</span>
          <b>{money(pending)}</b>
        </Row>
      </div>
      <form
        className={review ? "hidden" : "p-0 mt-4"}
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const date = String(form.get("date")),
            value = amount(form.get("amount"));
          warn("");
          wait(true);
          try {
            const data =
              period(date) === (paymentMonth ?? month)
                ? ledger
                : await api({
                    action: "read",
                    stay: nest.id,
                    month: period(date),
                  });
            if (data.locked)
              return warn(
                "The payment month is finalized. Choose a payment date in an open month.",
              );
            const participants = data.members
              .filter(
                (m) =>
                  m.role !== "GUEST" &&
                  m.start <= date &&
                  (!m.end || (m.end >= date && m.linked)),
              )
              .map((m) => m.id);
            if (!participants.includes(nest.me) || value < participants.length)
              return warn(
                "Choose a date when you were a resident and allow at least one paisa per resident.",
              );
            const possible = data.expenses.filter(
              (e) =>
                staffKind(e.kind) && e.payer === nest.me && e.amount === value,
            );
            const links = possible.length
              ? await api({
                  action: "staffLinks",
                  stay: nest.id,
                  month: period(date),
                })
              : [];
            setMatches(
              possible.map((expense) => ({
                expense,
                link: links.find((l) => l.expense === expense.id),
              })),
            );
            setRoster(
              data.members.filter(
                (m) =>
                  participants.includes(m.id) &&
                  m.start <= date &&
                  (!m.end || m.end >= date),
              ),
            );
            show({
              action: "staffPay",
              stay: nest.id,
              staff: person.id,
              version: person.version,
              month,
              date,
              amount: value,
              revision: data.revision,
              participants,
              method: form.get("method") as Profile["method"],
              outstanding: pending,
            });
          } catch {
            warn("Couldn’t load payment details. Try again.");
          } finally {
            wait(false);
          }
        }}
      >
        <fieldset
          className="border-0 p-0 m-0 min-w-0 grid gap-3"
          disabled={loading}
        >
          <Amount label="Amount paid" value={pending} max={pending} />
          <label>
            Payment date
            <input
              type="date"
              name="date"
              required
              defaultValue={latest}
              min={earliest}
              max={latest}
            />
          </label>
          <Method value={person.profile.method} />
          {error && <p role="alert">{error}</p>}
          <Button loading={loading && "Checking…"}>Review payment</Button>
        </fieldset>
      </form>
      {review && (
        <div className="grid gap-3 mt-4 text-body">
          <div className="review-merchant">
            <div>
              <strong>Paid by you</strong>
              <small>
                {review.method} · {displayDate(review.date)}
              </small>
            </div>
            <div className="review-total">
              <b>{money(review.amount)}</b>
              <small>
                {pending === review.amount
                  ? "Full salary balance"
                  : money(pending - review.amount) + " remaining"}
              </small>
            </div>
          </div>
          <SplitEditor model={editor} me={nest.me} members={roster} />
          <small>
            Confirm only if you already paid. This adds one expense in{" "}
            {review.date.slice(0, 7)}. No money will be transferred.
          </small>
          {matches.length > 0 && (
            <div className="rounded-xl p-3 bg-amber-50 text-amber-950 grid gap-2">
              <strong>Possible duplicate payment</strong>
              <span>
                You already recorded the same amount this month. Check before
                adding another payment.
              </span>
              {matches.map((item) => (
                <div key={item.expense.id} className="grid gap-1">
                  <span>
                    {displayDate(item.expense.date)} ·{" "}
                    {money(item.expense.amount)} ·{" "}
                    {item.link
                      ? item.link.name + " · " + item.link.period.slice(0, 7)
                      : "Unlinked"}
                  </span>
                  <Button variant="link" onClick={() => view(item)}>
                    View existing expense
                  </Button>
                </div>
              ))}
            </div>
          )}
          {inspect && (
            <LinkDialog
              stay={nest.id}
              expense={inspect.expense}
              link={inspect.link}
              revision={review.revision}
              payer="You"
              canEdit={!inspect.link}
              close={() => view(undefined)}
              done={linked}
              suggest={{ staff: person.id, month }}
            />
          )}
          <Button
            loading={saving && "Recording…"}
            disabled={!!editor.error}
            onClick={() => submit({ ...review, split: editor.split })}
          >
            {matches.length
              ? "Continue anyway and add expense"
              : "Confirm and add expense"}
          </Button>
          <Button variant="link" onClick={() => show(undefined)}>
            Back
          </Button>
        </div>
      )}
    </>
  );
}
