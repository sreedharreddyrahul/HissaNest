import { useState, useRef, useEffect, type ReactNode } from "react";
import { Search, Store, X, SlidersHorizontal } from "lucide-react";
import { api } from "./api.ts";
import type { Result } from "../contracts/stay.ts";
import { categories, type Expense, type Merchant } from "../domain/ledger.ts";

export type Tag = Merchant | null;
type Catalogue = Result<"listMerchants">["merchants"];
let request: Promise<Result<"listMerchants">> | undefined;
const load = () =>
  (request ??= api({ action: "listMerchants" }).catch((error) => {
    request = undefined;
    throw error;
  }));
export const selection = (tag: Tag) =>
  tag ? (tag.id ? { id: tag.id } : { name: tag.name }) : null;
export const tagKey = (tag?: Tag) =>
  tag?.id ?? (tag ? "custom:" + tag.name.toLowerCase() : "untagged");
export function MerchantIcon({ tag }: { tag?: Tag }) {
  const [failed, setFailed] = useState("");
  const key = tag?.iconKey;
  return key && /^[a-z0-9-]+$/.test(key) && failed !== key ? (
    <img
      className="merchant-icon"
      alt=""
      src={"/merchants/" + key + ".jpg"}
      onError={() => setFailed(key)}
    />
  ) : (
    <span className="merchant-icon">
      <Store size={20} />
    </span>
  );
}
export function Sheet({
  label,
  close,
  children,
  busy,
}: {
  label: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="expense-sheet"
      aria-label={label}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      {children}
    </dialog>
  );
}
export function MerchantPicker({
  expenses,
  tag,
  choose,
  filter = false,
}: {
  expenses: Expense[];
  tag: Tag;
  choose: (value: Tag) => void;
  filter?: boolean;
}) {
  const [open, show] = useState(false),
    [query, search] = useState(""),
    [items, set] = useState<Catalogue>(),
    [failed, fail] = useState(false),
    [retry, refresh] = useState(0);
  useEffect(() => {
    if (filter && !open) return;
    let live = true;
    fail(false);
    load().then(
      (result) => {
        if (live) set(result.merchants);
      },
      () => {
        if (live) fail(true);
      },
    );
    return () => {
      live = false;
    };
  }, [filter, open, retry]);
  const used = new Map<string, Merchant>();
  for (const e of expenses)
    if (e.merchant) used.set(tagKey(e.merchant), e.merchant);
  const options = new Map<string, Merchant>();
  for (const [key, value] of used)
    if (filter || !value.id || items?.some((m) => m.id === value.id))
      options.set(key, value);
  if (!filter) for (const t of items ?? []) options.set(t.id, t);
  if (filter && expenses.some((e) => !e.merchant))
    options.set("untagged", {
      id: "untagged",
      name: "Untagged",
      iconKey: null,
    });
  const q = query.trim().toLowerCase();
  const groups = new Map<string, Merchant[]>();
  for (const merchant of options.values()) {
    const item = items?.find((m) => m.id === merchant.id);
    const group = item
      ? categories[item.suggestedKind]
      : merchant.id
        ? "Other"
        : "Custom merchants";
    if (
      ![merchant.name, group, ...(item?.aliases ?? [])].some((value) =>
        value.toLowerCase().includes(q),
      )
    )
      continue;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(merchant);
  }
  const matches = [...groups.values()].flat();
  const custom =
    !filter && !!q && !matches.some((m) => m.name.toLowerCase() === q);
  function pick(t: Tag) {
    choose(t);
    show(false);
  }
  const label = filter ? "Filter by merchant" : "Choose a merchant";
  const openPicker = () => {
    search("");
    show(true);
  };
  return (
    <div className="merchant-picker">
      {filter ? (
        <button
          type="button"
          aria-label={label}
          className="merchant-filter"
          onClick={openPicker}
        >
          <SlidersHorizontal size={16} />
          <span>Merchant</span>
        </button>
      ) : (
        <>
          <div className="merchant-label">
            Merchant <small>Optional</small>
          </div>
          <div className="merchant-select">
            <button type="button" onClick={openPicker}>
              {tag ? (
                <>
                  <MerchantIcon tag={tag} />
                  {tag.name}
                </>
              ) : (
                <>
                  <Search size={17} />
                  Search or add a merchant
                </>
              )}
            </button>
            {tag && (
              <button type="button" onClick={() => pick(null)}>
                Clear
              </button>
            )}
          </div>
          {!tag && (
            <div className="merchant-quick">
              {[...options.values()].slice(0, 4).map((m) => (
                <button type="button" key={tagKey(m)} onClick={() => pick(m)}>
                  <MerchantIcon tag={m} />
                  {m.id === "swiggy-instamart" ? "Instamart" : m.name}
                </button>
              ))}
            </div>
          )}
          {failed && (
            <small>
              Merchant list unavailable. You can enter a name.{" "}
              <button type="button" onClick={() => refresh(retry + 1)}>
                Retry
              </button>
            </small>
          )}
        </>
      )}
      {open && (
        <Sheet label={label} close={() => show(false)}>
          <div className="bar">
            <h2>{label}</h2>
            <button
              type="button"
              aria-label="Close merchant picker"
              onClick={() => show(false)}
            >
              <X />
            </button>
          </div>
          <input
            autoFocus
            aria-label="Search merchants"
            placeholder="Search merchants or categories"
            value={query}
            maxLength={60}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (matches.length === 1) pick(matches[0]);
                else if (!matches.length && custom)
                  pick({ id: null, name: query.trim(), iconKey: null });
              }
            }}
          />
          <div className="merchant-options" key={q}>
            {filter && !q && (
              <button type="button" onClick={() => pick(null)}>
                All merchants
              </button>
            )}
            {[...groups]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([group, entries]) => (
                <div role="group" aria-label={group} key={group}>
                  <h3>{group}</h3>
                  {entries
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((m) => (
                      <button
                        type="button"
                        key={tagKey(m)}
                        onClick={() => pick(m)}
                      >
                        <MerchantIcon tag={m} />
                        <span>{m.name}</span>
                      </button>
                    ))}
                </div>
              ))}
            {custom && (
              <button
                type="button"
                onClick={() =>
                  pick({ name: query.trim(), id: null, iconKey: null })
                }
              >
                Use “{query.trim()}”
              </button>
            )}
            {filter && !matches.length && <small>No matching merchants</small>}
          </div>
        </Sheet>
      )}
    </div>
  );
}
