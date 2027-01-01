import { ListSkeleton, DetailSkeleton } from "./skeletons.tsx";
import { ProgressBar, Spinner } from "./loading.tsx";
import { Button, Card } from "./ui.tsx";
import { displayDate, indiaDate } from "../shared/dates.ts";
import { useEffect, useState } from "react";
import { Logo } from "./logo.tsx";
import { invitationCode, invitationURL } from "./invitations.ts";
import { api } from "./api.ts";
const permissions: Record<string, string> = {
  "bills:read":
    "Recurring schedules, invoice dates, amounts and payment status",
  "staff:read": "Staff names, roles and employment status",
  "staff:salary:read":
    "Salary statements and outstanding amounts with staff access",
  "staff:attendance:read": "Daily attendance with staff access",
  "alerts:read": "Reminders and dues for permitted bills and salaries",
  "bills:write": "Propose invoice updates, payments and expense links",
  "staff:salary:write": "Propose salary payments and expense link changes",
  "staff:attendance:write": "Propose attendance changes",
  "members:remove": "Propose removing a Nestmate with no outstanding balance",
  "budgets:read":
    "Your private budget and eligible Nest limits and suggestions",
  "budgets:write": "Propose setting or disabling monthly budgets",
  "history:read": "Nest change history including actor and action",
  "reports:read": "Spending reports, payment details and credits",
  "expenses:delete": "Propose removing your own bills",
  "settlements:undo": "Propose reversing payments you recorded",
  "onboarding:write": "Propose creating or joining Nests",
  "members:write": "Propose invitations, role changes and admin transfers",
  "expenses:write": "Propose new bills and edits to your bills",
  "availability:write": "Propose changes to your calendar",
  "settlements:write": "Propose recording payments you made",
  "stays:read": "Nest names and members",
  "ledger:read": "Expenses, splits, balances and settlements",
  "availability:read": "Your calendar and Nest availability counts",
};
const reviewId =
  location.pathname === "/connected-apps"
    ? new URLSearchParams(location.search).get("review")
    : null;
const manage = location.pathname === "/connected-apps";
type Preview = {
  client: string;
  label: string;
  refresh: boolean;
  choices: { id: string; name: string; resident: string }[];
  scopes: string[];
  redirect: string;
};
type Connection = {
  label: string | null;
  client: string;
  redirect: string;
  id: string;
  expires: string;
  stays: string[];
  scopes: string[];
};
type ResultPreview = {
  code: string;
  stay: string;
  inviter: string;
  person: string;
};
export function Connected() {
  const [review, setReview] = useState<{
    title?: string;
    join?: boolean;
    invitationCode?: string;
    details?: string[];
    status: string;
    expiresAt: string;
  }>();
  const [requested, choose] = useState<string[]>([]),
    [refresh, remember] = useState(false),
    [link, paste] = useState(""),
    [checked, verify] = useState<ResultPreview>();
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [busy, setBusy] = useState(true),
    [login, setLogin] = useState(false),
    [error, setError] = useState("");
  const [operation, track] = useState<{
    action: string;
    id?: string;
    reduced?: string[];
  }>();
  async function act(action: string, id?: string, reduced?: string[]) {
    track({ action, id, reduced });
    setBusy(true);
    try {
      if (action === "login") {
        const { url } = await api({
          action: "googleStart",
          intent: "continue",
        });
        sessionStorage.setItem(
          "hn-mcp-" + new URL(url).searchParams.get("state"),
          location.pathname + location.search,
        );
        location.assign(url);
        return;
      }
      if (action === "checkInvite") {
        const code = invitationCode(location.origin, link);
        verify({ code, ...(await api({ action: "preview", code })) });
        return;
      }
      const r = await fetch("/oauth/consent", {
        signal: AbortSignal.timeout(20000),
        method: "POST",
        headers: { "content-type": "application/json", "x-hissanest": "1" },
        body: JSON.stringify({
          action,
          query: location.search,
          stays: selected,
          scopes: action === "allow" ? requested : reduced,
          refresh,
          invitation: action === "approve" ? checked?.code : undefined,
          id,
        }),
      });
      if (r.status === 401) {
        setLogin(true);
        return;
      }
      if (!r.ok) throw Error();
      const data = await r.json();
      if (reviewId) setReview(data);
      else if (action === "connections") setConnections(data);
      else if (action === "disconnect")
        setConnections((list) => list.filter((c) => c.id !== id));
      else if (action === "restrict")
        setConnections((list) =>
          list.map((c) => (c.id === id ? { ...c, scopes: reduced! } : c)),
        );
      else if (action === "preview") {
        setPreview(data);
        choose(
          data.scopes.filter((s: string) =>
            ["stays:read", "ledger:read", "availability:read"].includes(s),
          ),
        );
      } else location.assign(data.url);
    } catch {
      setError(
        reviewId
          ? "Unable to verify this request. Refresh to check its status or ask for a new review."
          : "Unable to complete this request. Start a new connection from the app.",
      );
    } finally {
      track(undefined);
      setBusy(false);
    }
  }
  useEffect(() => {
    if (reviewId) void act("review", reviewId);
    else void act(manage ? "connections" : "preview");
  }, []);
  return (
    <main className="connected bg-surface grid gap-4.5 wrap-anywhere w-[min(92%,500px)] mx-auto my-[6vh] p-[clamp(18px,5vw,36px)] border border-solid border-line rounded-card shadow-card leading-normal">
      {busy && (
        <div className="fixed top-0 inset-x-0">
          <ProgressBar label="Checking access…" />
        </div>
      )}
      <a href="/">
        <Logo />
      </a>
      <small>
        {location.hostname.includes("dev") ||
        location.hostname === "localhost" ||
        location.hostname === "127.0.0.1"
          ? "DEVELOPMENT · CONNECTED APPS"
          : "CONNECTED APPS"}
      </small>
      <h1>
        {reviewId
          ? (review?.title ?? "Review change")
          : manage
            ? "Connected apps"
            : "Connect " + (preview?.label ?? "an app")}
      </h1>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <Button onClick={() => location.reload()}>Reload status</Button>
        </>
      ) : login ? (
        <Button
          loading={operation?.action === "login" && "Signing in…"}
          onClick={() => act("login")}
          disabled={busy}
        >
          Continue with Google
        </Button>
      ) : reviewId ? (
        !review ? (
          <DetailSkeleton label="Checking request…" />
        ) : review.status === "PENDING" ? (
          <>
            <ul className="change-details list-none p-0 m-0 tabular-nums">
              {review.details?.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
            <p>
              Review carefully. This request expires at{" "}
              {new Date(review.expiresAt).toLocaleTimeString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST.
            </p>
            {review.join && (
              <fieldset disabled={busy}>
                <legend>Private invitation</legend>
                <input
                  aria-label="Invitation link"
                  value={link}
                  onChange={(e) => {
                    paste(e.target.value);
                    verify(undefined);
                  }}
                />
                <button
                  disabled={busy || !link}
                  onClick={() => act("checkInvite")}
                >
                  {operation?.action === "checkInvite" && <Spinner />} Check
                  invitation
                </button>
                {checked && (
                  <p>
                    Join {checked.stay} as {checked.person}, invited by{" "}
                    {checked.inviter}.
                  </p>
                )}
              </fieldset>
            )}
            <div className="actions">
              <Button
                loading={operation?.action === "approve" && "Confirming…"}
                disabled={busy || (review.join && !checked)}

                onClick={() => act("approve", reviewId)}
              >
                Confirm change
              </Button>
              <button disabled={busy} onClick={() => act("reject", reviewId)}>
                {operation?.action === "reject" && <Spinner />} Reject
              </button>
            </div>
          </>
        ) : (
          <>
            {review.invitationCode && (
              <label>
                Copy this private invitation now. It expires in 48 hours.
                <input
                  readOnly
                  onFocus={(e) => e.target.select()}
                  value={invitationURL(location.origin, review.invitationCode)}
                />
              </label>
            )}
            <p role="status">
              {review.status === "APPLIED"
                ? "Change saved."
                : review.status === "REJECTED"
                  ? "Change rejected."
                  : review.status === "STALE"
                    ? "The Nest changed. Request a fresh review."
                    : "Request expired. Request a fresh review."}
            </p>
          </>
        )
      ) : manage ? (
        connections.length ? (
          connections.map((c) => (
            <Card key={c.id}>
              <h2>{c.label ?? "MCP Inspector"}</h2>
              <small>{c.redirect}</small>
              <br />
              <code>{c.client}</code>
              <p>
                {c.stays.length} {c.stays.length === 1 ? "Nest" : "Nests"} ·
                Expires {displayDate(indiaDate(c.expires))}{" "}
                {new Date(c.expires).toLocaleTimeString("en-IN", {
                  timeZone: "Asia/Kolkata",
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                IST
              </p>
              <ul>
                {c.scopes.map((s) => (
                  <li key={s}>
                    {permissions[s]}{" "}
                    {c.scopes.length > 1 && (
                      <Button
                        variant="link"
                        loading={
                          operation?.action === "restrict" &&
                          operation.id === c.id &&
                          !operation.reduced?.includes(s) &&
                          "Removing…"
                        }
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "Remove this permission? Reconnecting is required to restore it.",
                            )
                          )
                            void act(
                              "restrict",
                              c.id,
                              c.scopes.filter((x) => x !== s),
                            );
                        }}
                      >
                        Remove
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              <button disabled={busy} onClick={() => act("disconnect", c.id)}>
                {operation?.action === "disconnect" &&
                  operation.id === c.id && <Spinner />}{" "}
                Disconnect
              </button>
            </Card>
          ))
        ) : busy ? (
          <ListSkeleton label="Checking access…" amount={false} count={2} />
        ) : (
          <p>No active connections.</p>
        )
      ) : preview ? (
        <>
          <p>
            App names are self-reported. Verify the callback and app ID before
            continuing.
            <br />
            <code>{preview.client}</code>
            <br /> Access lasts 10 minutes.{" "}
            {requested.some((s) => !s.endsWith(":read"))
              ? "Every proposed change needs your separate confirmation here in HissaNest."
              : "This connection is read-only."}
          </p>
          <fieldset disabled={busy}>
            <legend>App permissions</legend>
            {preview.scopes.map((s) => (
              <label key={s}>
                <input
                  type="checkbox"
                  checked={requested.includes(s)}
                  onChange={(e) =>
                    choose(
                      e.target.checked
                        ? [...requested, s]
                        : requested.filter((x) => x !== s),
                    )
                  }
                />
                {permissions[s]}
              </label>
            ))}
            {preview.refresh && (
              <label>
                <input
                  type="checkbox"
                  checked={refresh}
                  onChange={(e) => remember(e.target.checked)}
                />
                Allow automatic renewal for up to 30 days
              </label>
            )}
          </fieldset>
          <fieldset disabled={busy}>
            <legend>Choose Nests to share</legend>
            {preview.choices.length === 0 && (
              <p>
                No Nests yet. A create or join request requires onboarding
                permission.
              </p>
            )}
            {preview.choices.map((s) => (
              <label key={s.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(s.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, s.id]
                        : selected.filter((x) => x !== s.id),
                    )
                  }
                />
                {s.name} · {s.resident}
              </label>
            ))}
          </fieldset>
          <p>
            Only approve a connection you started. You’ll return to{" "}
            {preview.redirect}.
          </p>
          <div className="actions">
            <Button
              disabled={
                busy ||
                !requested.length ||
                (!selected.length && !requested.includes("onboarding:write"))
              }
              loading={operation?.action === "allow" && "Connecting…"}
              onClick={() => act("allow")}
            >
              Allow access
            </Button>
            <button disabled={busy} onClick={() => act("deny")}>
              {operation?.action === "deny" && <Spinner />} Cancel
            </button>
          </div>
        </>
      ) : (
        <DetailSkeleton label="Checking request…" />
      )}
      <a href="/">Back to HissaNest</a>
    </main>
  );
}
