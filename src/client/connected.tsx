import { displayDate, indiaDate } from "../shared/dates.ts";
import { useEffect, useState } from "react";
import { Logo } from "./logo.tsx";
import { api } from "./api.ts";
const permissions: Record<string, string> = {
  "stays:read": "Nest names and housemates",
  "ledger:read": "Expenses, splits, balances and settlements",
  "availability:read": "Your calendar and housemate day counts",
};
const manage = location.pathname === "/connected-apps";
type Preview = {
  choices: { id: string; name: string; resident: string }[];
  scopes: string[];
  redirect: string;
};
type Connection = {
  id: string;
  expires: string;
  stays: string[];
  scopes: string[];
};
export function Connected() {
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [busy, setBusy] = useState(true),
    [login, setLogin] = useState(false),
    [error, setError] = useState("");
  async function act(action: string, id?: string) {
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
      const r = await fetch("/oauth/consent", {
        method: "POST",
        headers: { "content-type": "application/json", "x-hissanest": "1" },
        body: JSON.stringify({
          action,
          query: location.search,
          stays: selected,
          id,
        }),
      });
      if (r.status === 401) {
        setLogin(true);
        return;
      }
      if (!r.ok) throw Error();
      const data = await r.json();
      if (action === "connections") setConnections(data);
      else if (action === "disconnect")
        setConnections((list) => list.filter((c) => c.id !== id));
      else if (action === "preview") setPreview(data);
      else location.assign(data.url);
    } catch {
      setError(
        "Unable to complete this request. Start a new connection from MCP Inspector.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void act(manage ? "connections" : "preview");
  }, []);
  return (
    <main className="connected">
      <a href="/">
        <Logo />
      </a>
      <small>DEVELOPMENT · READ ONLY</small>
      <h1>{manage ? "Connected apps" : "Connect MCP Inspector"}</h1>
      {error ? (
        <p role="alert">{error}</p>
      ) : login ? (
        <button
          className="primary"
          onClick={() => act("login")}
          disabled={busy}
        >
          Continue with Google
        </button>
      ) : manage ? (
        connections.length ? (
          connections.map((c) => (
            <section key={c.id}>
              <h2>MCP Inspector</h2>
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
                  <li key={s}>{permissions[s]}</li>
                ))}
              </ul>
              <button disabled={busy} onClick={() => act("disconnect", c.id)}>
                Disconnect
              </button>
            </section>
          ))
        ) : (
          <p>{busy ? "Checking access…" : "No active connections."}</p>
        )
      ) : preview ? (
        <>
          <p>
            Allow this local client to read the following for 10 minutes. It
            cannot save changes.
          </p>
          <ul>
            {preview.scopes.map((s) => (
              <li key={s}>{permissions[s]}</li>
            ))}
          </ul>
          <fieldset disabled={busy}>
            <legend>Choose Nests to share</legend>
            {preview.choices.length === 0 && (
              <p>Create or join a Nest first.</p>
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
            Only approve if you started MCP Inspector on this device. You’ll
            return to {preview.redirect}.
          </p>
          <div className="actions">
            <button
              className="primary"
              disabled={busy || !selected.length}
              onClick={() => act("allow")}
            >
              Allow access
            </button>
            <button disabled={busy} onClick={() => act("deny")}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <p>Checking request…</p>
      )}
      <a href="/">Back to HissaNest</a>
    </main>
  );
}
