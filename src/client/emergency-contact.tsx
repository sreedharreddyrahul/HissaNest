import { LoadingState } from "./loading.tsx";
import {
  getCountries,
  getCountryCallingCode,
  type CountryCode,
} from "libphonenumber-js/max";
import {
  contactPhone,
  phoneParts,
  validContactPhone,
} from "../shared/contact-phone.ts";
import { useEffect, useState } from "react";
import { Copy, Phone, PhoneCall, X } from "lucide-react";
import type { Nest, Resident, Result } from "../contracts/nest.ts";
import { api } from "./api.ts";
import { Sheet } from "./merchants.tsx";
import { Button, Card, Row, Select } from "./ui.tsx";

const regions = new Intl.DisplayNames(["en"], { type: "region" });
const countries = getCountries()
  .map((code) => ({
    code,
    label: regions.of(code) + " (+" + getCountryCallingCode(code) + ")",
  }))
  .sort((a, b) => a.label.localeCompare(b.label, "en"));

type Contact = NonNullable<Result<"getContact">>;
const relationships = [
  "Parent",
  "Sibling",
  "Spouse",
  "Partner",
  "Child",
  "Friend",
  "Relative",
  "Other",
];

export function useContacts(nest: Nest) {
  const [status, setStatus] = useState<Map<string, boolean>>();
  const [person, select] = useState<Resident>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fail(false);
    api({ action: "contactStatus", stay: nest.id }, controller.signal)
      .then((rows) => {
        if (active) setStatus(new Map(rows.map((r) => [r.member, r.saved])));
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      controller.abort();
      active = false;
    };
  }, [nest.id, attempt]);
  return {
    status,
    select,
    failed,
    retry: () => retry((n) => n + 1),
    dialog: person && (
      <ContactDialog
        nest={nest}
        person={person}
        close={() => select(undefined)}
        changed={(saved) =>
          setStatus((old) => new Map(old).set(person.id, saved))
        }
      />
    ),
  };
}

export function MyContact({ nest, me }: { nest: Nest; me: Resident }) {
  const { status, select, dialog, failed, retry } = useContacts(nest);
  const saved = status?.get(me.id);
  return (
    <Card>
      <h2>
        <PhoneCall size={19} className="text-brand" />
        My emergency contact
      </h2>
      <p className="text-muted text-body my-3">
        Choose someone residents of {nest.name} can call in an emergency.
      </p>
      {failed ? (
        <Button variant="link" onClick={retry}>
          Couldn’t load contact. Retry
        </Button>
      ) : !status ? (
        <small>
          <LoadingState>Checking contact…</LoadingState>
        </small>
      ) : saved === undefined ? (
        <small>Available during your stay.</small>
      ) : (
        <Button variant="secondary" onClick={() => select(me)}>
          {saved ? "View emergency contact" : "Add emergency contact"}
        </Button>
      )}
      {dialog}
    </Card>
  );
}

function ContactDialog({
  nest,
  person,
  close,
  changed,
}: {
  nest: Nest;
  person: Resident;
  close: () => void;
  changed: (saved: boolean) => void;
}) {
  const stay = nest.id,
    member = person.id;
  const editable = nest.isAdmin || nest.me === member;
  const [contact, set] = useState<Contact | null>();
  const [mode, show] = useState<"view" | "edit" | "remove">("view");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [copied, copy] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    api({ action: "getContact", stay, member }, controller.signal)
      .then((value) => {
        if (active) {
          set(value);
          if (!value && editable) show("edit");
        }
      })
      .catch(() => {
        if (active)
          warn("Couldn’t open this contact. Check your access and try again.");
      });
    return () => {
      controller.abort();
      active = false;
    };
  }, [stay, member, attempt, editable]);
  async function save(value: Contact | null) {
    wait(true);
    warn("");
    try {
      if (value)
        await api({ action: "saveContact", stay, member, contact: value });
      else await api({ action: "deleteContact", stay, member });
      changed(!!value);
      set(value);
      copy(false);
      show("view");
      if (!value) close();
    } catch {
      warn("Couldn’t save changes. Check your access and try again.");
    } finally {
      wait(false);
    }
  }
  const [number, updateNumber] = useState(() => phoneParts(""));
  const [checked, checkPhone] = useState(false);
  const phone = contactPhone(number.digits, number.country);
  const invalid = checked && !phone;
  const [relation, choose] = useState("");
  const selected =
    relation ||
    (contact
      ? relationships.includes(contact.relationship)
        ? contact.relationship
        : "Other"
      : "");
  return (
    <Sheet label="Emergency contact" close={close} busy={busy}>
      <Row>
        <h2>
          <PhoneCall className="text-brand" size={20} />
          Emergency contact
        </h2>
        <button
          type="button"
          aria-label="Close emergency contact"
          disabled={busy}
          onClick={close}
        >
          <X size={19} />
        </button>
      </Row>
      <p className="mb-4 text-body text-muted wrap-anywhere">
        For {person.name} · {nest.name}
      </p>
      {error && (
        <p role="alert" className="text-negative text-body">
          {error}
        </p>
      )}
      {contact === undefined ? (
        error ? (
          <Button
            variant="link"
            onClick={() => {
              warn("");
              retry((n) => n + 1);
            }}
          >
            Retry
          </Button>
        ) : (
          <small>
            <LoadingState>Loading contact…</LoadingState>
          </small>
        )
      ) : mode === "edit" ? (
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const name = String(form.get("name")).trim(),
              relationship =
                selected === "Other"
                  ? String(form.get("custom")).trim()
                  : selected;
            if (!name || !relationship)
              return warn("Enter a name and relationship.");
            if (!phone) {
              checkPhone(true);
              e.currentTarget
                .querySelector("input[type=tel]")
                ?.scrollIntoView({ block: "nearest" });
              return;
            }
            void save({ name, relationship, phone });
          }}
        >
          <label>
            Contact name
            <input
              required
              name="name"
              maxLength={80}
              defaultValue={contact?.name}
            />
          </label>
          <label>
            Relationship
            <Select
              required
              value={selected}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Select relationship</option>
              {relationships.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Select>
          </label>
          {selected === "Other" && (
            <label>
              Specify relationship
              <input
                required
                maxLength={40}
                name="custom"
                defaultValue={
                  contact && !relationships.includes(contact.relationship)
                    ? contact.relationship
                    : ""
                }
              />
            </label>
          )}
          <PhoneField
            number={number}
            updateNumber={updateNumber}
            invalid={invalid}
            checkPhone={checkPhone}
          />
          <p className="bg-brand-soft rounded-xl p-3 text-body">
            The Nest admin, current members and{" "}
            {member === nest.me ? "you" : person.name} can see this contact.
            Please ask the contact’s permission before saving.
          </p>
          <Button disabled={busy} loading={busy && "Saving…"}>
            Save contact
          </Button>
        </form>
      ) : mode === "remove" ? (
        <>
          <p>Remove the emergency contact for {person.name}?</p>
          <div className="mt-4 flex justify-end">
            <Button
              variant="remove"
              disabled={busy}
              loading={busy && "Removing…"}
              onClick={() => save(null)}
            >
              Confirm removal
            </Button>
          </div>
        </>
      ) : contact ? (
        <div className="grid gap-4">
          <div className="bg-canvas rounded-xl p-4 wrap-anywhere">
            <strong>{contact.name}</strong>
            <small>{contact.relationship}</small>
            <Row>
              <span className="tabular-nums">{contact.phone}</span>
              <button
                type="button"
                aria-label="Copy phone number"
                className="text-brand gap-1 p-2"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(contact.phone);
                    copy(true);
                    warn("");
                  } catch {
                    warn("Select the number to copy it manually.");
                  }
                }}
              >
                <Copy size={16} />
                <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
              </button>
            </Row>
          </div>
          <a
            className="flex items-center justify-center gap-2 bg-brand text-surface rounded-xl py-3 font-medium hover:bg-brand-hover"
            href={"tel:" + contact.phone}
          >
            <Phone size={17} />
            Call now
          </a>
          {editable && (
            <Row>
              <Button
                variant="link"
                onClick={() => {
                  warn("");
                  updateNumber(phoneParts(contact.phone));
                  checkPhone(false);
                  show("edit");
                }}
              >
                Edit contact
              </Button>
              <Button
                variant="remove"
                onClick={() => {
                  warn("");
                  show("remove");
                }}
              >
                Remove contact
              </Button>
            </Row>
          )}
        </div>
      ) : (
        <p>No emergency contact has been added yet.</p>
      )}
    </Sheet>
  );
}

export function PhoneField({
  number,
  updateNumber,
  invalid,
  checkPhone,
  required = true,
}: {
  number: ReturnType<typeof phoneParts>;
  updateNumber: (n: ReturnType<typeof phoneParts>) => void;
  invalid: boolean;
  checkPhone: (ok: boolean) => void;
  required?: boolean;
}) {
  return (
    <>
      {" "}
      <div className="grid grid-cols-1 min-[480px]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-3">
        <label className="min-w-0">
          Country code
          <Select
            aria-label="Country code"
            value={number.country}
            onChange={(e) => {
              updateNumber({
                ...number,
                country: e.target.value as CountryCode,
              });
              checkPhone(!!number.digits);
            }}
          >
            {countries.map(({ code, label }) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </Select>
        </label>
        <label className="min-w-0">
          Phone number
          <input
            type="tel"
            className="h-11"
            name="phone"
            required={required}
            inputMode="tel"
            autoComplete="tel-national"
            maxLength={32}
            aria-invalid={invalid}
            aria-describedby={invalid ? "phone-error" : undefined}
            value={number.digits}
            onChange={(e) => {
              const digits = e.target.value;
              const pasted = digits.replace(/[\s().-]/g, "");
              updateNumber(
                validContactPhone(pasted)
                  ? phoneParts(pasted)
                  : { ...number, digits },
              );
            }}
            onBlur={() => checkPhone(true)}
          />
        </label>
      </div>
      {invalid && (
        <span
          role="alert"
          className="text-negative text-caption"
          id="phone-error"
        >
          {number.country === "IN"
            ? "Enter a valid 10-digit Indian phone number, including the area code for a landline."
            : "Enter a valid phone number for " +
              regions.of(number.country) +
              "."}
        </span>
      )}
    </>
  );
}
