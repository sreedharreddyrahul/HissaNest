import { Button } from "./ui.tsx";
import { useState } from "react";
import { api } from "./api.ts";
import { money } from "./money.ts";
import type { Result } from "../contracts/nest.ts";
const actions: Record<string, string> = {
  expense: "Expense added",
  editExpense: "Expense edited",
  removeExpense: "Expense removed",
  setExpenseMerchant: "Merchant changed",
  save: "Availability updated",
  add: "Invitation created",
  invite: "Invitation replaced",
  join: "Joined Nest",
  create: "Nest created",
  removeMember: "Removed from Nest",
  changeRole: "Role changed",
  transferAdmin: "Admin transferred",
  finalize: "Month finalized",
  recordPayment: "Payment recorded",
  settle: "Payments recorded",
  undoPayment: "Payment reversed",
};
function value(k: string, v: unknown) {
  if (
    typeof v === "number" &&
    (/Paise$/.test(k) || ["remaining", "surplus"].includes(k))
  )
    return money(v);
  return Array.isArray(v) ? v.join(", ") : String(v ?? "—");
}
export function History({ stay }: { stay: string }) {
  const [rows, set] = useState<Result<"history">>([]),
    [more, setMore] = useState(true),
    [busy, wait] = useState(false),
    [error, warn] = useState(false);
  async function load(reset = false) {
    wait(true);
    warn(false);
    try {
      const page = await api({
        action: "history",
        stay,
        before: reset ? undefined : rows.at(-1)?.id,
      });
      set(reset ? page : [...rows, ...page]);
      setMore(page.length === 40);
    } catch {
      warn(true);
    } finally {
      wait(false);
    }
  }
  return (
    <details
      className="my-5 wrap-anywhere [&_summary]:cursor-pointer [&_summary]:py-3 [&>summary]:text-heading [&>summary]:font-semibold [&_small]:mt-1.5 [&_details]:py-1 [&_details_p]:text-[13px] [&_details_p]:my-1.5"
      onToggle={(e) => {
        if (e.currentTarget.open) void load(true);
      }}
    >
      <summary>Change history</summary>
      <p>
        Changes in this Nest and your personal account, newest first. Times
        shown in India.
      </p>
      {rows.map((r) => {
        const record = r.after ?? r.before ?? {};
        return (
          <details
            className="border-0 border-t border-solid border-line"
            key={r.id}
          >
            <summary className="block">
              <b>{actions[r.operation] ?? r.operation}</b> ·{" "}
              {r.entity.replace(/([a-z])([A-Z])/g, "$1 $2")}
              {record.title ? " · " + String(record.title) : ""}
              <small>
                {r.actor} · {r.source} ·{" "}
                {new Date(r.at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}
              </small>
            </summary>
            {Array.from(
              new Set([
                ...Object.keys(r.before ?? {}),
                ...Object.keys(r.after ?? {}),
              ]),
            )
              .filter((k) => k !== "stayId")
              .map((k) => (
                <p key={k}>
                  <b>{k.replace(/([a-z])([A-Z])/g, "$1 $2")}</b>{" "}
                  {r.before &&
                  r.after &&
                  JSON.stringify(r.before[k]) !== JSON.stringify(r.after[k])
                    ? value(k, r.before[k]) + " → "
                    : ""}
                  {value(k, record[k])}
                </p>
              ))}
          </details>
        );
      })}
      {error ? (
        <p role="alert">Unable to load changes. Try again.</p>
      ) : !busy && !rows.length ? (
        <p>No changes yet.</p>
      ) : null}
      {more && (
        <Button disabled={busy} variant="link" onClick={() => load()}>
          {busy ? "Loading…" : "Load more"}
        </Button>
      )}
    </details>
  );
}
