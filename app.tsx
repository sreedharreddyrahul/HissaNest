import { Workspace, type Tab } from "./workspace.js";
import type { Ledger } from "./ledger.ts";
import { RequestFailure, saveAvailability } from "./availability.ts";
import { appName } from "./brand.js";
import { useState, useEffect, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  startRegistration,
  startAuthentication,
} from "@simplewebauthn/browser";
import {
  House,
  UserPlus,
  KeyRound,
  LogOut,
  ArrowRight,
  Plus,
  ChevronLeft,
  ChevronRight,
  Users,
  Copy,
  CalendarDays,
  ShieldCheck,
} from "lucide-react";
import "./style.css";
type Stay = {
  id: string;
  name: string;
  locality: string;
  isAdmin: boolean;
  me: string;
};
type Person = {
  id: string;
  name: string;
  start: string;
  end: string | null;
  role: string;
  linked: boolean;
  dates?: string | null;
  home?: number;
  away?: number;
};
type View = Ledger & { members: Person[]; revision: number; locked: boolean };
const today = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata",
}).format(new Date());
const prismaPreview = location.origin === "http://localhost:4391";
const local = prismaPreview || location.origin === "http://localhost:4390";
async function api(data: unknown) {
  const r = await fetch("/api/stay", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-HissaNest": "1" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(20000),
  }).catch(() => {
    throw new RequestFailure(
      503,
      "Could not reach the server. Please try again.",
    );
  });
  if (!r.ok)
    throw new RequestFailure(
      r.status,
      (
        {
          401: "Sign in again.",
          403: "Access denied. Check your code or passkey.",
          409: "Details changed. Reload to see the latest version.",
          429: "Too many attempts. Try again in five minutes.",
          400: "Check your dates and details.",
        } as Record<number, string>
      )[r.status] || "Service unavailable. Try again later.",
    );
  return r.json().catch(() => {
    throw new RequestFailure(
      502,
      "Incomplete server response. Please try again.",
    );
  });
}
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
function daysFor(p: Person, m: string) {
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
const count = (s: string, x: string) => s.split(x).length - 1;
function App() {
  const [tab, setTab] = useState<Tab>("Dashboard");
  const [stays, list] = useState<Stay[] | null>(null),
    [stay, setStay] = useState<Stay>(),
    [view, setView] = useState<View>(),
    [month, setMonth] = useState(today.slice(0, 7)),
    [days, edit] = useState(""),
    [original, baseline] = useState(""),
    [page, show] = useState("loading"),
    [pending, wait] = useState(false),
    [error, warn] = useState(""),
    [code, invite] = useState(""),
    [paint, brush] = useState("A"),
    [note, notice] = useState("");
  function nav(x: string) {
    window.scrollTo(0, 0);
    show(x);
    warn("");
    notice("");
    invite("");
  }
  async function run(job: () => Promise<void>) {
    if (pending) return;
    wait(true);
    warn("");
    notice("");
    try {
      await job();
    } catch (e) {
      window.scrollTo(0, 0);
      const message = e instanceof Error ? e.message : "Please retry.";
      if (message === "Sign in again.") {
        list(null);
        setStay(undefined);
        setView(undefined);
        nav("login");
      } else
        warn(
          e instanceof DOMException
            ? "Passkey request cancelled or unavailable."
            : message,
        );
    } finally {
      wait(false);
    }
  }
  async function load(s: Stay, m: string) {
    const v: View = await api({ action: "read", stay: s.id, month: m + "-01" });
    const mine = daysFor(
      v.members.find((x) => x.id === s.me)!,
      m,
    );
    setView(v);
    setStay(s);
    setMonth(m);
    edit(mine);
    baseline(mine);
    nav("home");
  }
  async function refresh(id?: string) {
    const all: Stay[] = await api({ action: "list" });
    list(all);
    setTab("Dashboard");
    if (all.length) {
      let preferred = id;
      if (!preferred) {
        try {
          preferred = localStorage.getItem("hn-default") ?? undefined;
        } catch {}
      }
      await load(all.find((s) => s.id === preferred) || all[0], month);
    } else nav("create");
  }
  useEffect(() => {
    void run(() => refresh());
  }, []);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    void run(async () => {
      if (page === "login" || page === "signup") {
        const signup = page === "signup";
        const optionsJSON = await api({ action: "begin", signup, ...fields });
        const response = signup
          ? await startRegistration({ optionsJSON })
          : await startAuthentication({ optionsJSON });
        await api({ action: "finish", response });
        await refresh();
      } else {
        const result = await api({ action: page, stay: stay?.id, ...fields });
        if (page === "add") {
          await load(stay!, month);
          setTab("Housemates");
          invite(result.code);
        } else await refresh(result.id);
      }
    });
  }
  const dirty = days !== original;
  const leave = () => !dirty || confirm("Discard unsaved dates?");
  function move(step: number) {
    const date = new Date(month + "-01T00:00Z");
    date.setUTCMonth(date.getUTCMonth() + step);
    if (leave()) void run(() => load(stay!, date.toISOString().slice(0, 7)));
  }
  const auth = page === "login" || page === "signup";
  const titles: Record<string, string> = {
    login: "Welcome back",
    signup: "Create your account",
    create: "Create a Stay",
    join: "Join a Stay",
    add: "Invite housemate",
  };
  const signOut = () =>
    leave() &&
    void run(async () => {
      await api({ action: "logout" });
      location.reload();
    });
  const form =
    page === "loading" ? (
      <p>Opening your Stay…</p>
    ) : page !== "home" ? (
      <div className="welcome">
        <aside>
          <span className="eyebrow">SHARED LIVING</span>
          <h1>
            One home.
            <br />
            Fair shares.
          </h1>
          <p>
            Track who’s home, share household bills and settle up together each
            month.
          </p>
          <Illustration />
        </aside>
        <form key={page} onSubmit={submit}>
          {stay && (
            <button
              type="button"
              disabled={pending}
              onClick={() => nav("home")}
            >
              <ChevronLeft size={16} />
              Back to Stay
            </button>
          )}
          <h2>{titles[page]}</h2>
          {page === "add" && stay && (
            <p>
              Create a single-use code for {stay.name}. Share it privately with
              your housemate after they register.
            </p>
          )}
          {auth ? (
            <>
              <p>
                {page === "login"
                  ? "Use your device’s fingerprint, face recognition or PIN to sign in."
                  : "Save a passkey to your device or password manager. Keep a synced copy to avoid losing access."}
              </p>
              {page === "signup" && !local && (
                <label>
                  Private registration code
                  <input
                    name="code"
                    type="password"
                    required
                    autoComplete="off"
                  />
                </label>
              )}
            </>
          ) : page === "join" ? (
            <label>
              Invitation code
              <input
                name="code"
                required
                autoComplete="off"
                placeholder="Paste your single-use code"
              />
            </label>
          ) : (
            <>
              {page === "create" && (
                <>
                  <label>
                    Stay name
                    <input
                      name="name"
                      placeholder="Lakeview Flat"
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
                {page === "add" ? "Housemate’s name" : "Your name"}
                <input name="person" required maxLength={60} />
              </label>
              <label>
                Member since
                <input
                  type="date"
                  name="date"
                  required
                  defaultValue={month + "-01"}
                />
              </label>
              {page === "add" && (
                <label>
                  Responsibility
                  <select name="role">
                    <option value="OWNER">Owner · shares common bills</option>
                    <option value="MEMBER">Member · selected expenses</option>
                  </select>
                </label>
              )}
              <small>
                Owners share rent, electricity, Wi-Fi, maid and cook costs even
                while away.
              </small>
            </>
          )}
          <button className="primary" disabled={pending}>
            {auth && <KeyRound size={19} />}
            {pending
              ? "Please wait…"
              : page === "login"
                ? "Sign in with a passkey"
                : page === "signup"
                  ? "Create passkey"
                  : page === "add"
                    ? "Create invitation"
                    : titles[page]}
            <ArrowRight size={17} />
          </button>
          {page !== "add" && (
            <button
              type="button"
              disabled={pending}
              className="link"
              onClick={() =>
                nav(
                  auth
                    ? page === "login"
                      ? "signup"
                      : "login"
                    : page === "join"
                      ? "create"
                      : "join",
                )
              }
            >
              {auth
                ? page === "login"
                  ? "New here? Create an account"
                  : "Already registered? Sign in"
                : page === "join"
                  ? "Create a Stay instead"
                  : "Have an invitation? Join a Stay"}
            </button>
          )}
          {auth && (
            <small className="secure">
              <ShieldCheck size={17} />
              {local
                ? prismaPreview
                  ? "Local preview · stored in Prisma Postgres"
                  : "Local workspace · stored on this Mac"
                : "Private workspace · invitation only"}
            </small>
          )}
        </form>
      </div>
    ) : null;
  const feedback = (
    <>
      {error && <p role="alert">{error}</p>}
      {code && (
        <section className="invite">
          <b>Single-use invitation · valid for 48 hours</b>
          <p>
            Share privately with the intended housemate. They’ll need a
            registered account.
          </p>
          <code>{code}</code>
          <button
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(code);
                notice("Copied");
              })
            }
          >
            <Copy size={16} />
            Copy code
          </button>
          <button onClick={() => invite("")}>Dismiss</button>
        </section>
      )}
      {note && <p role="status">{note}</p>}
    </>
  );
  if (!stay || !view || !stays)
    return (
      <>
        <header>
          <div className="wrap bar">
            <div className="logo">
              <House size={35} />
              {appName}
            </div>
            {stays && (
              <button disabled={pending} onClick={signOut}>
                <LogOut size={17} />
                Sign out
              </button>
            )}
          </div>
        </header>
        <main className="wrap" aria-busy={pending}>
          {feedback}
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
  const post = async (data: Record<string, unknown>, message: string) => {
    let saved = false;
    await run(async () => {
      const selected = { stay: stay.id, month: month + "-01" };
      try {
        await api({ ...data, ...selected, revision: view.revision });
        saved = true;
        await load(stay, month);
        notice(message);
      } catch (e) {
        if (saved)
          throw Error("Saved. Refresh the page to see the latest balances.");
        if (e instanceof RequestFailure && e.status >= 500)
          throw Error(
            "Could not confirm the update. Refresh and check the expense list before trying again.",
          );
        throw e;
      }
    });
    return saved;
  };
  const calendar = (
    <section id="availability">
      <fieldset disabled={pending || view.locked || !days.replaceAll("-", "")}>
        <div className="totals">
          {["Home", "Away", "Unknown"].map((x, i) => (
            <button
              key={x}
              className={"HA?"[i].replace("?", "U")}
              aria-pressed={paint === "HA?"[i]}
              onClick={() => brush("HA?"[i])}
            >
              {x} · {count(days, "HA?"[i])}
            </button>
          ))}
        </div>
        <p>
          {view.locked
            ? "This month is finalized."
            : !days.replaceAll("-", "")
              ? "You weren’t a resident during this month. Choose another month."
              : "Choose Home, Away or Unknown, then tap dates. Save becomes available when you change a date."}
        </p>
        <div className="calendar">
          {"Mon Tue Wed Thu Fri Sat Sun".split(" ").map((x) => (
            <small key={x}>{x}</small>
          ))}
          {Array.from(
            {
              length: (new Date(month + "-01T00:00Z").getUTCDay() + 6) % 7,
            },
            (_, i) => (
              <span key={i} />
            ),
          )}
          {[...days].map((x, i) => (
            <button
              key={i}
              className={x === "?" ? "U" : x}
              aria-label={`${i + 1} ${x === "?" ? "unknown" : x === "H" ? "home" : x === "A" ? "away" : "outside stay"}`}
              disabled={x === "-"}
              onClick={() => {
                notice("");
                edit(days.slice(0, i) + paint + days.slice(i + 1));
              }}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <div className="actions">
          {["Home all month", "Away all month", "Clear"].map((x, i) => (
            <button
              key={x}
              onClick={() => {
                notice("");
                edit(days.replace(/[^-]/g, "HA?"[i]));
                brush("AHH"[i]);
              }}
            >
              {x}
            </button>
          ))}
        </div>
        <button
          className="primary"
          disabled={!dirty}
          onClick={() =>
            run(async () => {
              const selection = {
                stay: stay.id,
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
                  const mine = fresh.members.find((m) => m.id === stay.me);
                  if (!mine) throw Error("Stay membership changed");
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
            })
          }
        >
          {view.locked
            ? "Month finalized"
            : pending
              ? "Please wait…"
              : "Save availability"}
        </button>
      </fieldset>
    </section>
  );

  const housemates = (
    <section id="housemates">
      {stay.isAdmin && view.members.length === 1 && (
        <p className="only-person">
          You’re the first resident. Use <b>Invite housemate</b> to create a
          code for someone else.
        </p>
      )}
      {view.members.map((m) => {
        const d = m.id === stay.me ? days : daysFor(m, month);
        return (
          <div className="person" key={m.id}>
            <span>{m.name[0].toUpperCase()}</span>
            <div>
              <b>
                {m.name}
                {m.id === stay.me ? " (you)" : ""}
              </b>
              <small>
                {m.role === "OWNER" ? "Owner" : "Member"} ·{" "}
                {m.home ?? count(d, "H")} home · {m.away ?? count(d, "A")} away
                · {count(d, "?") - (m.home ?? 0) - (m.away ?? 0)} unknown
              </small>
              {!m.linked && stay.isAdmin && (
                <button
                  className="link"
                  disabled={pending}
                  onClick={() =>
                    run(async () =>
                      invite(
                        (
                          await api({
                            action: "invite",
                            stay: stay.id,
                            member: m.id,
                          })
                        ).code,
                      ),
                    )
                  }
                >
                  Replace invitation
                </button>
              )}
            </div>
          </div>
        );
      })}
      <p className="info">
        Owners share rent, electricity, Wi-Fi, maid and cook costs even when
        away. Unknown days stay unconfirmed.
      </p>
    </section>
  );

  return (
    <Workspace
      stay={stay}
      stays={stays}
      members={view.members}
      ledger={view}
      days={days}
      month={month}
      tab={tab}
      busy={pending}
      go={go}
      open={open}
      move={move}
      post={post}
      change={(id) => {
        if (leave())
          void run(() =>
            load(
              stays.find((s) => s.id === id)!,
              month,
            ),
          );
      }}
      signOut={signOut}
      calendar={calendar}
      housemates={housemates}
      art={<Illustration />}
      feedback={feedback}
      overlay={form}
    />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
