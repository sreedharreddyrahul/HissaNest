import { displayDate, indiaDate } from "../src/shared/dates.ts";
import { appName } from "../src/shared/brand.js";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  ReceiptText,
  Users,
  ContactRound,
  Plus,
  ArrowRightLeft,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  Utensils,
  Car,
  ShoppingBasket,
  Popcorn,
  Zap,
  X,
  Wallet,
  Palmtree,
  House,
  PartyPopper,
  UserRound,
} from "lucide-react";
import { friends, groups, categories, type Entry } from "./model.ts";
import "./style.css";
const money = (n: number) =>
  "₹" +
  (Math.abs(n) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const pages = ["Dashboard", "Expenses", "Groups", "Friends"];
function Art() {
  return (
    <svg className="art" viewBox="0 0 350 180" fill="none" aria-hidden="true">
      <ellipse cx="196" cy="159" rx="96" ry="7" fill="#d9d0ff" />
      <g stroke="#8463ed" strokeWidth="2" strokeDasharray="5 5">
        <path d="M5 130Q59 141 82 88C106 29 24 57 68 104S186 83 192 65M247 90Q310 144 346 73" />
      </g>
      <g stroke="#302454" strokeWidth="2.6" strokeLinejoin="round">
        <g transform="rotate(-11 186 100)">
          <rect x="123" y="50" width="131" height="94" rx="13" fill="#6141d1" />
          <path d="M136 58H246V96H132Q121 58 136 58" fill="#392882" />
          <g transform="rotate(26 200 72)">
            <rect x="166" y="17" width="69" height="88" rx="3" fill="#92e4bc" />
            <path d="M176 36q9 0 9-10h32q0 10 9 10v48h-50z" stroke="#308765" />
            <circle cx="201" cy="61" r="13" fill="#4ab58c" stroke="none" />
          </g>
          <rect
            x="140"
            y="48"
            width="92"
            height="57"
            rx="6"
            fill="#fff9ed"
            transform="rotate(-9 140 48)"
          />
          <path
            d="M123 61Q124 73 137 73H246Q259 73 259 86V141Q259 153 246 153H137Q123 153 123 139Z"
            fill="#956eff"
          />
          <path
            d="M132 84H244Q250 84 250 90V136Q250 144 243 144H140Q132 144 132 136Z"
            stroke="#d7c6ff"
            strokeDasharray="4 4"
            strokeWidth="1.6"
          />
          <rect x="215" y="98" width="50" height="29" rx="12" fill="#6340cb" />
          <circle cx="230" cy="112" r="6" fill="#ffd361" />
        </g>
        {[
          [103, 124, 21],
          [282, 43, 17],
        ].map(([x, y, r]) => (
          <g
            key={x}
            transform={`translate(${x} ${y}) rotate(${x === 103 ? -17 : 19})`}
          >
            <circle cx="4" cy="1" r={r} fill="#f3a431" />
            <circle r={r} fill="#ffda69" />
            <path
              d="M-6 -8H6M-6 -3H6M-5 -8Q7 -8 1 0Q-1 2 -6 2L2 10"
              strokeLinecap="round"
            />
          </g>
        ))}
        <path
          fill="white"
          d="M110 18q1 13 13 14-12 1-13 14-1-13-13-14 12-1 13-14M298 117q1 11 11 12-10 1-11 12-1-11-11-12 10-1 11-12"
        />
      </g>
    </svg>
  );
}
function App() {
  const [rows, setRows] = useState<Entry[]>([]),
    [page, go] = useState(0),
    [modal, show] = useState(""),
    [friend, pick] = useState(0),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    fetch("/api")
      .then((r) => r.json())
      .then(setRows)
      .catch(() => warn("Cannot load data. Refresh to retry."));
  }, []);
  useEffect(() => {
    if (modal) {
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [modal]);
  const balances = friends.map((_, i) =>
    rows.reduce((a, r) => a + (r.friend === i ? r.delta : 0), 0),
  );
  const owed = balances.reduce((a, b) => a + Math.max(b, 0), 0),
    owe = balances.reduce((a, b) => a + Math.max(-b, 0), 0);
  function open(m: string, i = 0) {
    pick(i);
    warn("");
    show(m);
  }
  async function save(data: FormData) {
    wait(true);
    try {
      const response = await fetch("/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          friend,
          version: rows.length,
          settle: modal === "Settle up",
          title: data.get("title"),
          total: Math.round(Number(data.get("total")) * 100),
          paid: data.get("payer") === "me",
          group: Number(data.get("group")),
          category: Number(data.get("category")),
        }),
      });
      if (!response.ok) {
        warn(
          response.status === 409
            ? "Data changed. Refresh this page before saving."
            : "Check the details and try again.",
        );
        return;
      }
      setRows(await response.json());
      show("");
      go(0);
    } catch {
      warn("Could not reach the server.");
    } finally {
      wait(false);
    }
  }
  function expenses(list: Entry[]) {
    return list.length ? (
      list.map((r, i) => {
        const Icon = [
            Utensils,
            Car,
            ShoppingBasket,
            Popcorn,
            Zap,
            ArrowRightLeft,
          ][r.category],
          payment = r.category === 5;
        return (
          <div className="row" key={i}>
            <span className={"icon c" + r.category}>
              <Icon />
            </span>
            <div className="grow">
              <b>{r.title}</b>
              <small>
                {groups[r.group]} · {displayDate(indiaDate(r.date))}
              </small>
            </div>
            <div className="payer">
              {(payment ? r.delta < 0 : r.delta > 0)
                ? "You"
                : friends[r.friend].split(" ")[0]}{" "}
              paid<small>{money(r.total)}</small>
            </div>
            <div
              className={
                "amount " + (payment ? "" : r.delta > 0 ? "green" : "red")
              }
            >
              <b>{money(r.delta)}</b>
              <small>
                {payment
                  ? "Settled"
                  : r.delta > 0
                    ? "You lent"
                    : "You borrowed"}
              </small>
            </div>
          </div>
        );
      })
    ) : (
      <p>No activity yet.</p>
    );
  }
  const title = (name: string, target: number) => (
    <div className="section">
      <h2>{name}</h2>
      {!page && (
        <button className="link" onClick={() => go(target)}>
          View all <ArrowRight size={16} />
        </button>
      )}
    </div>
  );
  return (
    <>
      <header>
        <div className="wrap bar">
          <button className="logo" onClick={() => go(0)}>
            <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
              <rect width="36" height="36" rx="11" fill="#6744ea" />
              <path
                d="M8 15 18 7l10 8v11a2 2 0 0 1-2 2h-5v-9h-6v9h-5a2 2 0 0 1-2-2Z"
                fill="none"
                stroke="white"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
            </svg>
            {appName}
          </button>
          <nav>
            {pages.map((p, i) => {
              const Icon = [LayoutDashboard, ReceiptText, Users, ContactRound][
                i
              ];
              return (
                <button
                  key={p}
                  className={page === i ? "active" : ""}
                  onClick={() => go(i)}
                >
                  <Icon size={18} />
                  {p}
                </button>
              );
            })}
          </nav>
          <button className="profile" onClick={() => open("Demo profile")}>
            <span className="avatar" aria-hidden="true">
              R
            </span>
            Rahul <ChevronDown size={16} />
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="heading">
          <div>
            <h1>{page ? pages[page] : "Overview"}</h1>
            {!page && <p>Welcome back, Rahul! Here’s where you stand.</p>}
          </div>
          <div className="actions">
            <button
              className="btn"
              disabled={!owed && !owe}
              onClick={() => open("Settle up", balances.findIndex(Boolean))}
            >
              <ArrowRightLeft size={18} />
              Settle up
            </button>
            <button className="btn purple" onClick={() => open("Add expense")}>
              <Plus size={20} />
              Add expense
            </button>
          </div>
        </div>
        {error && !modal && <p>{error}</p>}
        {!page && (
          <div className="banner">
            <div>
              <label>
                <Wallet size={19} />
                Total balance
              </label>
              <strong>
                {owed < owe ? "−" : owed > owe ? "+" : ""}
                {money(owed - owe)}
              </strong>
            </div>
            <div>
              <label>
                <ArrowDownLeft className="green" />
                You are owed
              </label>
              <strong className="green">{money(owed)}</strong>
            </div>
            <div>
              <label>
                <ArrowUpRight className="red" />
                You owe
              </label>
              <strong className="red">{money(owe)}</strong>
            </div>
            <Art />
          </div>
        )}
        <div className={page ? "" : "grid"}>
          {page < 2 && (
            <section>
              {title(page ? "All activity" : "Recent expenses", 1)}
              {expenses(
                page ? rows : rows.filter((r) => r.category !== 5).slice(0, 5),
              )}
            </section>
          )}
          {(page === 0 || page === 3) && (
            <section>
              {title("Friend balances", 3)}
              {friends.map((name, i) => (
                <button
                  className="row"
                  key={name}
                  onClick={() => open(name, i)}
                >
                  <span className="avatar" aria-hidden="true">
                    {name
                      .split(" ")
                      .map((part) => part[0])
                      .join("")}
                  </span>
                  <div className="grow">
                    <b>{name}</b>
                    <small>
                      {balances[i] > 0
                        ? "Owes you"
                        : balances[i]
                          ? "You owe"
                          : "Settled up"}
                    </small>
                  </div>
                  <b
                    className={
                      balances[i] > 0 ? "green" : balances[i] ? "red" : ""
                    }
                  >
                    {money(balances[i])}
                  </b>
                  <ChevronRight size={17} color="#9998a7" />
                </button>
              ))}
            </section>
          )}
        </div>
        {page === 2 &&
          groups.map((g, i) => {
            const Icon = [Palmtree, House, PartyPopper, UserRound][i];
            return (
              <section key={g}>
                <h2>
                  <Icon /> {g}
                </h2>
                {expenses(rows.filter((r) => r.group === i))}
              </section>
            );
          })}
        <dialog ref={dialog} onCancel={() => show("")}>
          <div className="section">
            <h2>{modal}</h2>
            <button aria-label="Close" onClick={() => show("")}>
              <X />
            </button>
          </div>
          {modal === "Demo profile" ? (
            <p>
              Rahul · INR · Local demo
              <br />
              Sample balances reset on server restart. No payments are sent.
            </p>
          ) : friends.includes(modal) ? (
            <>
              {expenses(rows.filter((r) => r.friend === friend))}
              <button
                className="btn purple"
                onClick={() =>
                  open(balances[friend] ? "Settle up" : "Add expense", friend)
                }
              >
                {balances[friend] ? "Settle up" : "Add expense"}
              </button>
            </>
          ) : (
            modal && (
              <form
                key={modal}
                onSubmit={(e) => {
                  e.preventDefault();
                  save(new FormData(e.currentTarget));
                }}
              >
                <label>
                  Friend
                  <span className="select-box">
                    <select
                      value={friend}
                      onChange={(e) => pick(+e.target.value)}
                    >
                      {friends.map((f, i) => (
                        <option
                          key={f}
                          value={i}
                          disabled={modal === "Settle up" && !balances[i]}
                        >
                          {f}
                        </option>
                      ))}
                    </select>
                  </span>
                </label>
                {modal === "Add expense" ? (
                  <>
                    <label>
                      Description
                      <input
                        name="title"
                        required
                        maxLength={60}
                        pattern=".*\S.*"
                        placeholder="e.g. Dinner"
                      />
                    </label>
                    <label>
                      Total amount (₹)
                      <input
                        name="total"
                        type="number"
                        min=".02"
                        max="1000000"
                        step=".01"
                        required
                      />
                    </label>
                    <label>
                      Paid by
                      <span className="select-box">
                        <select name="payer">
                          <option value="me">You</option>
                          <option value="them">{friends[friend]}</option>
                        </select>
                      </span>
                    </label>
                    {[groups, categories.slice(0, 5)].map((list, i) => (
                      <label key={i}>
                        {i ? "Category" : "Group"}
                        <span className="select-box">
                          <select name={i ? "category" : "group"}>
                            {list.map((x, j) => (
                              <option key={x} value={j}>
                                {x}
                              </option>
                            ))}
                          </select>
                        </span>
                      </label>
                    ))}
                    <p>
                      Split equally between you two. The payer covers any odd
                      paise.
                    </p>
                  </>
                ) : (
                  <p>
                    Record that{" "}
                    {balances[friend] > 0
                      ? friends[friend] + " paid you"
                      : "you paid " + friends[friend]}{" "}
                    {money(balances[friend])} across all groups. No money will
                    be transferred.
                  </p>
                )}
                {error && <p role="alert">{error}</p>}
                <button disabled={busy} className="btn purple">
                  {modal === "Add expense"
                    ? "Save expense"
                    : "Record settlement"}
                </button>
              </form>
            )
          )}
        </dialog>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
