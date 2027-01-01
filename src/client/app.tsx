import { LazySection } from "./lazy-section.tsx";
import { DashboardSkeleton, ListSkeleton } from "./skeletons.tsx";
import {
  labels,
  type Operation,
  PageActivity,
  ProgressBar,
  Spinner,
} from "./loading.tsx";
import { Button, Card } from "./ui.tsx";
import "./tailwind.generated.css";
import { NestmateActions } from "./nestmate-actions.tsx";
import { useProfilePhoto } from "./profile-photo.tsx";
import { DateField } from "./date-field.tsx";
import { AvailabilityCalendar } from "./availability-calendar.tsx";
import { Workspace, type Tab } from "./workspace.js";
import { invitationURL, invitationCode } from "./invitations.ts";
import type { Result, Nest, Resident, View } from "../contracts/nest.ts";
import { api, type LedgerCommand } from "./api.ts";
import { RequestFailure, saveAvailability } from "./availability.ts";
import { Profile } from "./profile.tsx";
import { Logo } from "./logo.tsx";
import { lazy, useState, useEffect, useRef, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { startAuthentication } from "@simplewebauthn/browser";
import {
  UserPlus,
  ArrowRight,
  Plus,
  ChevronLeft,
  ChevronRight,
  Users,
  Copy,
  CalendarDays,
  ShieldCheck,
  CircleCheck,
} from "lucide-react";
import { roleLabel } from "../domain/roles.ts";
const Nestmates = lazy(() =>
  import("./nestmates.tsx").then((m) => ({ default: m.Nestmates })),
);
const Connected = lazy(() =>
  import("./connected.tsx").then((m) => ({ default: m.Connected })),
);
const today = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata",
}).format(new Date());
const prismaPreview = location.origin === "http://localhost:4391";
const local = prismaPreview || location.origin === "http://localhost:4390";
function Illustration() {
  return (
    <svg viewBox="0 0 440 265" aria-hidden="true" className="scene">
      <circle cx="323" cy="79" r="48" fill="#ffca74" />
      <path
        d="M0 231Q63 152 160 197T340 179Q395 162 440 200V265H0"
        fill="#c6b5ff"
      />
      <g stroke="#342453" strokeWidth="3" strokeLinejoin="round">
        <path
          d="M45 219q-32-33-13-71t30 21q31-40 29 0t-46 50M372 214q-20-68 16-111t28 58q31-20 15 21t-59 32"
          fill="#88d6ad"
        />
        <path d="M107 108L199 37l133 55v142H107z" fill="#fff9ef" />
        <path d="M203 111h132v123H203z" fill="#ffcb91" />
        <path d="M251 46V15h28v46" fill="#fbaf85" />
        <path d="M74 112L155 30h126l75 82H208l-53-57-56 57z" fill="#8764eb" />
        <path d="M154 30l78 82H208l-53-57-56 57H74z" fill="#ad94ff" />
        <path d="M133 234v-70a23 23 0 0 1 46 0v70" fill="#7752dc" />
        {[222, 284].map((x) => (
          <g key={x}>
            <rect x={x} y="137" width="34" height="50" rx="3" fill="#d6f1ff" />
            <path d={`M${x + 17} 137v50m-17-25h34`} />
          </g>
        ))}
        <circle cx="155" cy="98" r="14" fill="#ffda74" />
        <circle cx="167" cy="194" r="3" fill="#ffda74" />
        <path
          d="M28 234H413M54 69q14-19 28 0H28q0-13 12-11 5-26 22-9"
          strokeLinecap="round"
          fill="#fff"
        />
        <path
          d="M86 234q-35-28-8-42t32 7q32-8 21 35zM300 234q-17-37 15-29 9-35 35-19t8 48z"
          fill="#8dd9b3"
        />
      </g>
    </svg>
  );
}
function daysFor(p: Resident, m: string) {
  const d = new Date(m + "-01T00:00Z");
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  const days = Array.from({ length: d.getUTCDate() }, (_, i) => {
    const date = m + "-" + String(i + 1).padStart(2, "0");
    return date < p.start || (p.end && date > p.end) ? "-" : "?";
  }) as string[];
  for (const x of p.dates?.split(",") || [])
    days[Number(x.slice(0, -1)) - 1] = x.slice(-1);
  return days.join("");
}
function App() {
  const [incoming, setIncoming] = useState<
    Result<"preview"> & { code: string }
  >();
  const [google, setGoogle] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [tab, setTab] = useState<Tab>("Dashboard");
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [nests, list] = useState<Nest[] | null>(null),
    [nest, setNest] = useState<Nest>(),
    [view, setView] = useState<View>(),
    [month, setMonth] = useState(today.slice(0, 7)),
    [days, edit] = useState(""),
    [original, baseline] = useState(""),
    [page, show] = useState("loading"),
    [operation, wait] = useState<Operation>(),
    [error, warn] = useState(""),
    [code, invite] = useState(""),
    [note, notice] = useState("");
  const photo = useProfilePhoto(nests);
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => notice(""), 2000);
    return () => window.clearTimeout(timer);
  }, [note]);
  function nav(x: string, preserveScroll = false) {
    if (x === "home" && incoming) clearInvitation();
    if (!preserveScroll) window.scrollTo(0, 0);
    show(x);
    warn("");
    notice("");
    invite("");
  }
  const running = useRef(false);
  const pending = !!operation;
  async function run(job: () => Promise<void>, action: Operation = "update") {
    if (running.current) return;
    running.current = true;
    wait(action);
    warn("");
    notice("");
    try {
      await job();
    } catch (e) {
      window.scrollTo(0, 0);
      const message = e instanceof Error ? e.message : "Please retry.";
      if (message === "Sign in again.") {
        list(null);
        setLegacy(false);
        setNest(undefined);
        setView(undefined);
        nav("login");
      } else
        warn(
          e instanceof DOMException
            ? "Passkey request cancelled or unavailable."
            : message,
        );
    } finally {
      running.current = false;
      wait(undefined);
    }
  }
  async function load(s: Nest, m: string) {
    const v: View = await api({ action: "read", stay: s.id, month: m + "-01" });
    const self = v.members.find((x) => x.id === s.me)!;
    const mine = daysFor(self, m);
    setView(v);
    setNest({ ...s, isAdmin: self.role === "ADMIN" });
    if (
      self.role === "GUEST" &&
      (tab === "Nestmates" || tab === "Nest Staff" || tab === "Recurring bills")
    )
      setTab("Dashboard");
    setMonth(m);
    edit(mine);
    baseline(mine);
    nav("home", s.id === nest?.id && m === month && page === "home");
  }
  async function refresh(id?: string) {
    const all: Nest[] = await api({ action: "list" });
    list(all);
    setTab("Dashboard");
    if (all.length) {
      let preferred = id;
      if (!preferred) {
        try {
          preferred = localStorage.getItem("hn-default") ?? undefined;
        } catch {}
      }
      const selected = all.find((s) => s.id === preferred) || all[0];
      setLoadingAdmin(selected.isAdmin);
      await load(selected, month);
    } else nav("create");
  }
  function clearInvitation() {
    setIncoming(undefined);
    history.replaceState(null, "", "/");
  }
  async function join(token: string) {
    try {
      const result = await api({ action: "join", code: token });
      clearInvitation();
      await refresh(result.id);
    } catch (e) {
      if (!(e instanceof RequestFailure) || ![403, 409].includes(e.status))
        throw e;
      clearInvitation();
      await refresh();
      warn(
        e.status === 409
          ? "This account already belongs to that Nest. The invitation is still available for another account."
          : "This invitation expired or was replaced or used. Ask the Nest admin for a new link.",
      );
    }
  }
  async function showInvitation(value: string) {
    const token = invitationCode(location.origin, value);
    let details;
    try {
      details = await api({ action: "preview", code: token });
    } catch (e) {
      if (!(e instanceof RequestFailure) || e.status !== 403) throw e;
      clearInvitation();
      await refresh().catch((error) => {
        if (error instanceof RequestFailure && error.status === 401)
          nav("login");
        else throw error;
      });
      warn(
        "This invitation expired or was replaced or used. Ask the Nest admin for a new link.",
      );
      return;
    }
    history.replaceState(null, "", invitationURL(location.origin, token));
    setIncoming({ ...details, code: token });
    const all = await api({ action: "list" });
    list(all);
    nav("accept");
  }
  async function startGoogle() {
    const { url } = await api({ action: "googleStart", intent: "continue" });
    if (incoming)
      sessionStorage.setItem(
        "hn-join-" + new URL(url).searchParams.get("state"),
        incoming.code,
      );
    location.assign(url);
  }
  async function initialize() {
    const params = new URLSearchParams(location.search);
    const state = params.get("state");
    if (state) history.replaceState(null, "", "/");
    const options = await api({ action: "authOptions" });
    setGoogle(options.google);
    setLegacy(options.legacy);
    if (state) {
      const key = "hn-join-" + state;
      const mcpKey = "hn-mcp-" + state;
      const token = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      const code = params.get("code");
      try {
        if (!code) throw Error("Google sign-in cancelled.");
        await api({ action: "googleFinish", code, state });
        const pending = sessionStorage.getItem(mcpKey);
        sessionStorage.removeItem(mcpKey);
        if (
          pending &&
          ["/oauth/authorize", "/connected-apps"].includes(
            pending.split("?")[0],
          )
        )
          return location.assign(pending);
        setLegacy(false);
        if (token) return await join(token);
        await refresh();
      } catch (error) {
        if (token)
          history.replaceState(null, "", invitationURL(location.origin, token));
        await (token ? showInvitation(token) : refresh()).catch((e) => {
          if (e instanceof RequestFailure && e.status === 401) nav("login");
          else throw e;
        });
        warn(
          error instanceof RequestFailure && error.status === 409
            ? "Google sign-in could not be completed. Try again."
            : error instanceof Error
              ? error.message
              : "Google sign-in failed.",
        );
      } finally {
        sessionStorage.removeItem(mcpKey);
      }
      return;
    }
    if (location.hash.startsWith("#join=")) {
      try {
        invitationCode(location.origin, location.href);
      } catch {
        clearInvitation();
        nav("login");
        warn("Incomplete invitation. Ask for a new link.");
        return;
      }
      await showInvitation(location.href);
    } else await refresh();
  }
  useEffect(() => {
    void run(initialize, "initialize");
  }, []);
  useEffect(() => {
    function changed() {
      if (location.hash.startsWith("#join=") && leave()) location.reload();
    }
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, [days, original]);
  const googleButton = (submit: boolean) => (
    <button
      type={submit ? "submit" : "button"}
      className="google-signin"
      disabled={pending || !google}
      onClick={submit ? undefined : () => void run(startGoogle, "signIn")}
    >
      <img src="/google.svg" alt="" width="20" height="20" />
      {operation === "signIn" ? (
        <>
          <Spinner /> Signing in…
        </>
      ) : (
        "Continue with Google"
      )}
    </button>
  );
  async function restore() {
    try {
      const optionsJSON = await api({ action: "restoreStart" });
      const response = await startAuthentication({ optionsJSON });
      await api({ action: "restoreFinish", response: { ...response } });
      await refresh();
      notice("Your existing Nest is now linked to Google.");
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 403)
        throw Error(
          "Use the original device credential within five minutes of Google sign-in. Sign out and try again if needed.",
        );
      throw e;
    }
  }
  const recoveryActions = legacy ? (
    <>
      <h3>Move your Nest to Google</h3>
      <p>
        Continue with Google, then choose Restore my Nest and verify your
        original passkey once. Your balances and membership will remain
        together.
      </p>
      {googleButton(false)}
    </>
  ) : nests?.length === 0 ? (
    <>
      <h3>Already had a Nest?</h3>
      <p>
        Verify your old passkey once to connect your existing Nest to this
        Google account.
      </p>
      <Button
        variant="secondary"
        disabled={pending}
        loading={operation === "restore" && labels.restore}
        onClick={() => void run(restore, "restore")}
      >
        Restore my Nest
      </Button>
    </>
  ) : null;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const field = (name: string) => String(fields.get(name) ?? "");
    void run(
      async () => {
        if (page === "login") {
          if (google) await startGoogle();
        } else if (page === "accept" && incoming) {
          await join(incoming.code);
        } else if (page === "join") {
          await showInvitation(field("code"));
        } else if (page === "add" && nest) {
          const role = field("role");
          if (role !== "GUEST" && role !== "MEMBER")
            throw Error("Choose a role");
          const result = await api({
            action: "add",
            stay: nest.id,
            person: field("person"),
            date: field("date"),
            role,
          });
          await load(nest, month);
          setTab("Nestmates");
          invite(result.code);
        } else if (page === "create") {
          const result = await api({
            action: "create",
            name: field("name"),
            locality: field("locality"),
            person: field("person"),
            date: field("date"),
          });
          await refresh(result.id);
        }
      },
      page === "login"
        ? "signIn"
        : page === "join"
          ? "check"
          : page === "accept"
            ? "join"
            : "create",
    );
  }
  const dirty = days !== original;
  const leave = () => !dirty || confirm("Discard unsaved dates?");
  function move(step: number) {
    const date = new Date(month + "-01T00:00Z");
    date.setUTCMonth(date.getUTCMonth() + step);
    if (leave())
      void run(() => load(nest!, date.toISOString().slice(0, 7)), "month");
  }
  const auth = page === "login";
  const titles: Record<string, string> = {
    accept: "Join this Nest",
    login: "Welcome to HissaNest",
    create: "Create a Nest",
    join: "Join a Nest",
    add: "Invite to Nest",
  };
  const signOut = () =>
    leave() &&
    void run(async () => {
      await api({ action: "logout" });
      location.reload();
    }, "signOut");
  // Only a successful Nest list confirms a session. The ledger determines the role.
  if (page === "loading" && !error)
    return nests?.length && !incoming ? (
      <DashboardSkeleton month={month} showInvite={loadingAdmin} />
    ) : null;
  const form =
    page !== "loading" && page !== "home" ? (
      <div className="welcome grid grid-cols-2 max-[851px]:grid-cols-1 max-[851px]:max-w-135 overflow-hidden max-w-242.5">
        <aside>
          <span className="text-caption font-bold text-brand-hover tracking-[.125rem]">
            SHARED LIVING
          </span>
          <h1>
            One Nest.
            <br />
            Fair shares.
          </h1>
          <p>
            Track availability, share Nest bills and settle up together each
            month.
          </p>
          <Illustration />
        </aside>
        <form key={page} onSubmit={submit}>
          {nest && !incoming && (
            <button
              type="button"
              disabled={pending}
              onClick={() => nav("home")}
            >
              <ChevronLeft size={16} />
              Back to Nest
            </button>
          )}
          <h2>{incoming ? "Join " + incoming.stay : titles[page]}</h2>
          {incoming && (
            <p>
              <strong>{incoming.inviter}</strong> invited you to join as{" "}
              <strong>{incoming.person}</strong>.{" "}
              {page === "accept"
                ? "Continue with the signed-in account, or switch accounts."
                : "Sign in or create an account to accept."}
            </p>
          )}
          {page === "add" && nest && (
            <p>
              Create a private link for {nest.name}. Your invitee can sign in or
              register when they open it.
            </p>
          )}
          {auth ? (
            google ? (
              !incoming && (
                <p>
                  Sign in or create an account to manage your shared expenses.
                </p>
              )
            ) : (
              <p role="alert">
                Google sign-in is unavailable on this site. Please try again
                later.
              </p>
            )
          ) : page === "accept" ? null : page === "join" ? (
            <label>
              Invitation link or code
              <input
                name="code"
                required
                autoComplete="off"
                placeholder="Paste the link from your Nest admin"
              />
            </label>
          ) : (
            <>
              {page === "create" && (
                <>
                  <label>
                    Nest name
                    <input
                      name="name"
                      placeholder="Lakeview Nest"
                      required
                      maxLength={60}
                    />
                  </label>
                  <label>
                    City or locality
                    <input
                      name="locality"
                      placeholder="Bengaluru"
                      required
                      maxLength={60}
                    />
                  </label>
                </>
              )}
              <label>
                {page === "add" ? "Invitee’s name" : "Your name"}
                <input name="person" required maxLength={60} />
              </label>
              <DateField label="Member since" initial={month + "-01"} />
              {page === "add" && (
                <label>
                  Nest role
                  <span className="select-box">
                    <select name="role">
                      <option value="MEMBER">
                        Member · shares common bills
                      </option>
                      <option value="GUEST">
                        Guest · only their own transactions
                      </option>
                    </select>
                  </span>
                </label>
              )}
              <small>
                Residents share rent, maintenance, electricity, Wi-Fi, maid and
                cook costs even while away.
              </small>
            </>
          )}
          {auth ? (
            googleButton(true)
          ) : (
            <Button
              disabled={pending}
              loading={
                operation &&
                ["create", "join", "check"].includes(operation) &&
                labels[operation]
              }
            >
              {page === "add"
                ? "Create invitation"
                : page === "accept"
                  ? "Accept invitation"
                  : page === "join"
                    ? "Review invitation"
                    : titles[page]}
              <ArrowRight size={17} />
            </Button>
          )}
          {incoming && (
            <Button
              type="button"
              variant="link"
              disabled={pending}
              onClick={() => {
                clearInvitation();
                if (nest) nav("home");
                else if (nests) void run(() => refresh());
                else nav("login");
              }}
            >
              Decline for now
            </Button>
          )}
          {page === "accept" && (
            <Button
              type="button"
              variant="link"
              disabled={pending}
              onClick={() =>
                void run(async () => {
                  await api({ action: "logout" });
                  list(null);
                  setNest(undefined);
                  setView(undefined);
                  nav("login");
                })
              }
            >
              Switch account
            </Button>
          )}
          {(page === "create" || page === "join") && (
            <Button
              type="button"
              disabled={pending}
              variant="link"
              onClick={() => nav(page === "join" ? "create" : "join")}
            >
              {page === "join"
                ? "Create a Nest instead"
                : "Have an invitation? Join a Nest"}
            </Button>
          )}
          {auth && (
            <small className="secure justify-center mt-2 pt-6 text-caption border-0 border-t border-solid border-line">
              <ShieldCheck size={17} />
              {local
                ? prismaPreview
                  ? "Local preview · stored in Prisma Postgres"
                  : "Local workspace · stored on this Mac"
                : "Only invited members can join a Nest"}
            </small>
          )}
        </form>
      </div>
    ) : null;
  const feedback = (
    <>
      {error && <p role="alert">{error}</p>}
      {code && (
        <Card className="invite">
          <b>Single-use invitation · valid for 48 hours</b>
          <p>
            Share this link privately with the person you invited. Anyone with
            the link can claim their place.
          </p>
          <code>{invitationURL(location.origin, code)}</code>
          <button
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(
                  invitationURL(location.origin, code),
                );
                notice("Copied");
              })
            }
          >
            <Copy size={16} />
            Copy invitation link
          </button>
          <button onClick={() => invite("")}>Dismiss</button>
        </Card>
      )}
      <div role="status" aria-atomic="true">
        {note && (
          <div className="success-toast fixed z-10 flex items-center gap-2.5 w-max max-w-[calc(100vw-32px)] rounded-xl bg-ink px-4.5 py-3 text-body font-medium text-surface pointer-events-none shadow-float">
            <CircleCheck size={18} aria-hidden="true" />
            {note}
          </div>
        )}
      </div>
    </>
  );
  if (!nest || !view || !nests)
    return (
      <>
        <header>
          <div className="wrap flex items-center justify-between gap-2.5 h-19 max-[720px]:h-16">
            <div className="logo">
              <Logo />
            </div>
            {nests && (
              <Profile photo={photo.src} busy={pending} signOut={signOut} />
            )}
          </div>
        </header>
        {operation && <ProgressBar label={labels[operation]} />}
        <main className="wrap" aria-busy={pending}>
          {feedback}
          {nests && !incoming && recoveryActions && (
            <Card className="settings restore-nest">{recoveryActions}</Card>
          )}
          {form}
          {error && page === "loading" && (
            <button onClick={() => location.reload()}>Retry</button>
          )}
        </main>
      </>
    );
  const go = (next: Tab) => {
    if (pending || !leave()) return;
    edit(original);
    setTab(next);
    nav("home");
  };
  const open = (page: string) => {
    if (!pending && leave()) {
      edit(original);
      nav(page);
    }
  };
  const post = async (data: LedgerCommand, message: string) => {
    let saved = false;
    await run(
      async () => {
        const target =
          data.action === "recordPayment" ? data.month.slice(0, 7) : month;
        try {
          await api({
            month: target + "-01",
            revision: view.revision,
            ...data,
            stay: nest.id,
          });
          saved = true;
          await load(nest, target);
          notice(message);
        } catch (e) {
          if (saved)
            throw Error("Saved. Refresh the page to see the latest balances.");
          throw e;
        }
      },
      data.action === "openSettlements" ||
        data.action === "removeExpense" ||
        data.action === "recordPayment"
        ? data.action
        : "save",
    );
    return saved;
  };
  const calendar = (
    <AvailabilityCalendar
      key={nest.id + month + original}
      month={month}
      days={days}
      original={original}
      pending={pending}
      locked={view.locked}
      change={(next) => {
        notice("");
        edit(next);
      }}
      save={() =>
        run(async () => {
          const selection = {
            stay: nest.id,
            month: month + "-01",
          };
          const result = await saveAvailability(
            days,
            view.revision,
            () =>
              api({
                action: "save",
                ...selection,
                revision: view.revision,
                days,
              }),
            async () => {
              const fresh: View = await api({
                action: "read",
                ...selection,
              });
              const mine = fresh.members.find((m) => m.id === nest.me);
              if (!mine) throw Error("Nest membership changed");
              return {
                revision: fresh.revision,
                locked: fresh.locked,
                days: daysFor(mine, month),
              };
            },
          );
          setView({ ...view, revision: result.revision });
          baseline(days);
          notice("Availability saved");
        }, "availability")
      }
    />
  );

  const nestmates = (
    <LazySection fallback={<ListSkeleton label="Loading nestmates…" />}>
      <Nestmates
        key={nest.id}
        nest={nest}
        members={view.members}
        expenses={view.expenses}
        photo={photo.src}
        daysForMember={(m) => (m.id === nest.me ? days : daysFor(m, month))}
        actions={(m) =>
          nest.isAdmin &&
          m.role !== "ADMIN" &&
          !m.end && (
            <NestmateActions
              person={m}
              busy={pending}
              choose={(action) => {
                const role = m.role === "GUEST" ? "MEMBER" : "GUEST";
                const prompts = {
                  changeRole:
                    "Make " +
                    m.name +
                    " a " +
                    roleLabel[role] +
                    "? " +
                    (role === "MEMBER"
                      ? "They will see all Nest history and share common bills."
                      : "They will see only their own transactions and stop sharing automatic bills.") +
                    " Existing splits stay unchanged.",
                  transferAdmin:
                    "Make " +
                    m.name +
                    " the Nest admin? You’ll remain a member and lose admin privileges.",
                  removeMember:
                    "Remove " +
                    m.name +
                    " from " +
                    nest.name +
                    "? They will lose access and their past transactions will stay in the Nest.",
                  invite:
                    "Replace the invitation for " +
                    m.name +
                    "? Their old link will stop working.",
                };
                if (!confirm(prompts[action])) return;
                void run(async () => {
                  const target = { stay: nest.id, member: m.id };
                  if (action === "invite") {
                    invite((await api({ action, ...target })).code);
                    return;
                  }
                  if (action === "transferAdmin") {
                    await api({ action, ...target });
                    await refresh(nest.id);
                    setTab("Nestmates");
                    notice(m.name + " is now the Nest admin.");
                    return;
                  }
                  if (action === "removeMember") {
                    try {
                      await api({ action, ...target });
                    } catch (err) {
                      if (err instanceof RequestFailure && err.status === 422)
                        throw Error(
                          m.name +
                            " still has an outstanding amount in the Nest. Settle all amounts they owe or are owed before removing them.",
                        );
                      throw err;
                    }
                  } else await api({ action, ...target, role });
                  await load(nest, month);
                  notice(
                    action === "removeMember"
                      ? m.name + " was removed from the Nest."
                      : "Role changed",
                  );
                });
              }}
            />
          )
        }
      />
    </LazySection>
  );

  return (
    <PageActivity.Provider value={operation}>
      <Workspace
        key={nest.id}
        photo={photo}
        nest={nest}
        nests={nests}
        members={view.members}
        ledger={view}
        changeSettlementView={(value) =>
          void run(async () => {
            await api(
              typeof value === "boolean"
                ? {
                    action: "setSettlementView",
                    stay: nest.id,
                    showDirectBalances: value,
                  }
                : { action: "setSettlementDay", stay: nest.id, day: value },
            );
            await load(nest, month);
            notice("Settlement preferences updated");
          })
        }
        reversePayment={(payment) =>
          void run(async () => {
            await api({
              action: "undoPayment",
              payment,
              stay: nest.id,
              month: month + "-01",
              revision: view.revision,
            });
            await load(nest, month);
            notice("Payment reversed");
          })
        }
        days={days}
        month={month}
        tab={tab}
        busy={pending}
        go={go}
        open={open}
        move={move}
        post={post}
        refreshExpenses={(silent = false) =>
          run(async () => {
            if (silent) {
              // Preserve unsaved availability and its original conflict revision.
              if (!dirty)
                setView(
                  await api({
                    action: "read",
                    stay: nest.id,
                    month: month + "-01",
                  }),
                );
              return;
            }
            await load(nest, month);
            notice("Expenses refreshed");
          }, "refresh")
        }
        change={(id) => {
          if (leave())
            void run(
              () =>
                load(
                  nests.find((s) => s.id === id)!,
                  month,
                ),
              "initialize",
            );
        }}
        recovery={recoveryActions}
        signOut={signOut}
        calendar={calendar}
        nestmates={nestmates}
        art={<Illustration />}
        feedback={feedback}
        overlay={form}
      />
    </PageActivity.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  ["/oauth/authorize", "/connected-apps"].includes(location.pathname) ? (
    <LazySection fallback={null}>
      <Connected />
    </LazySection>
  ) : (
    <App />
  ),
);
