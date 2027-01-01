import { providers } from "../shared/bill-providers.ts";
import { ListSkeleton } from "./skeletons.tsx";
import { SheetBusy, ProgressBar } from "./loading.tsx";
import { Row } from "./ui.tsx";
import { useState, useRef, useEffect, type ReactNode } from "react";
import {
  Search,
  Store,
  Ellipsis,
  X,
  SlidersHorizontal,
  House,
  Building2,
  BrushCleaning,
  ChefHat,
  Gamepad2,
  Wrench,
  Hammer,
  Zap,
  PaintRoller,
  AirVent,
  WashingMachine,
  Droplets,
  Flame,
  Wifi,
  ReceiptText,
} from "lucide-react";
import { api } from "./api.ts";
import type { Result } from "../contracts/nest.ts";
import {
  categories,
  staffKind,
  type Expense,
  type Merchant,
  type Kind,
} from "../domain/ledger.ts";

export type Tag = (Merchant & { suggestedKind?: Kind }) | null;
type Catalogue = Result<"listMerchants">["merchants"];
let request: Promise<Result<"listMerchants">> | undefined;
const load = () =>
  (request ??= api({ action: "listMerchants" }).catch((error) => {
    request = undefined;
    throw error;
  }));
const icons: Record<string, typeof Store> = {
  other: Ellipsis,
  rent: House,
  building: Building2,
  gas: Flame,
  wifi: Wifi,
  bill: ReceiptText,
  cleaning: BrushCleaning,
  cook: ChefHat,
  games: Gamepad2,
  plumber: Droplets,
  carpenter: Hammer,
  electrician: Zap,
  painter: PaintRoller,
  air: AirVent,
  appliance: WashingMachine,
  repair: Wrench,
};
export const tagKey = (tag?: Tag) =>
  tag?.id ?? (tag ? "custom:" + tag.name.toLowerCase() : "untagged");
export function MerchantIcon({ tag }: { tag?: Tag }) {
  const [failed, setFailed] = useState("");
  const key = tag?.iconKey;
  const Icon = key && Object.hasOwn(icons, key) ? icons[key] : undefined;
  if (Icon)
    return (
      <span className="merchant-icon service-icon">
        <Icon size={19} />
      </span>
    );
  return key && /^[a-z0-9-]+$/.test(key) && failed !== key ? (
    <img
      className="merchant-icon"
      alt=""
      width={42}
      height={42}
      loading="lazy"
      decoding="async"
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
  tray = false,
  label,
  close,
  children,
  busy,
}: {
  label: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
  tray?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={tray ? "expense-sheet alerts-tray" : "expense-sheet"}
      aria-label={label}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <SheetBusy.Provider value={!!busy}>
        {busy && <ProgressBar label={label + " in progress"} />}
        {children}
      </SheetBusy.Provider>
    </dialog>
  );
}
export function MerchantPicker({
  expenses,
  tag,
  choose,
  filter = false,
  onlyKind,
  allowSalary = false,
  onBills,
}: {
  expenses: Expense[];
  tag: Tag;
  choose: (value: Tag) => void;
  filter?: boolean;
  onlyKind?: Kind;
  allowSalary?: boolean;
  onBills?: (services: Catalogue) => void;
}) {
  const [section, changeSection] = useState("");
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
  // The shortcut is UI-only. Only a real catalogue merchant can enter the ledger.
  const services = onBills
    ? (items?.filter((t) => Object.hasOwn(providers, t.suggestedKind)) ?? [])
    : [];
  const shortcut = {
    id: "recurring-bills",
    name: allowSalary ? "Recurring bills" : "One-off bill",
    iconKey: "bill",
  };
  if (services.length) options.set(shortcut.id, shortcut);
  const aliases = services.flatMap((t) => [
    t.name,
    categories[t.suggestedKind],
    t.id,
    ...t.aliases,
  ]);

  if (filter) for (const [key, value] of used) options.set(key, value);
  else
    for (const t of items ?? [])
      if (
        !services.includes(t) &&
        (onlyKind
          ? t.suggestedKind === onlyKind
          : !staffKind(t.suggestedKind) ||
            (allowSalary && t.id === "staff-salary"))
      )
        options.set(t.id, t);
  if (filter && expenses.some((e) => !e.merchant))
    options.set("untagged", {
      id: "untagged",
      name: "Untagged",
      iconKey: null,
    });
  const q = query.trim().toLowerCase();
  const sections = new Set<string>();
  const groups = new Map<string, Merchant[]>();
  for (const merchant of options.values()) {
    const item = items?.find((m) => m.id === merchant.id);
    const group =
      merchant === shortcut
        ? "Nest"
        : item
          ? ["RENT", "SOCIETY_MAINTENANCE"].includes(item.suggestedKind)
            ? "Nest"
            : categories[item.suggestedKind]
          : merchant.id
            ? "Other"
            : "Custom merchants";
    sections.add(group);
    if (section && group !== section) continue;
    if (
      ![
        merchant.name,
        group,
        ...(item?.aliases ?? []),
        ...(merchant === shortcut ? aliases : []),
        ...(!filter && allowSalary && merchant.id === "staff-salary"
          ? ["cook", "cooking", "maid", "cleaning", "helper", "homehelp"]
          : []),
      ].some((value) => value.toLowerCase().includes(q))
    )
      continue;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(merchant);
  }
  const matches = [...groups.values()].flat();
  const fallback =
    !filter && !onlyKind && !matches.length && q && options.get("other");
  function pick(t: Tag) {
    if (t === shortcut && onBills) onBills(services);
    else choose(t);
    show(false);
  }
  const label = filter ? "Filter by merchant" : "Choose a merchant";
  const openPicker = () => {
    search("");
    changeSection("");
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
          <div className="merchant-label">Merchant or service</div>
          <div className="merchant-select">
            <button type="button" onClick={openPicker}>
              {tag ? (
                <>
                  <MerchantIcon tag={tag} />
                  {tag.name}{" "}
                  {tag.suggestedKind &&
                    tag.name !== categories[tag.suggestedKind] && (
                      <small>· {categories[tag.suggestedKind]}</small>
                    )}
                </>
              ) : (
                <>
                  <Search size={17} />
                  Choose a merchant or service
                </>
              )}
            </button>
            {tag && (
              <button type="button" onClick={openPicker}>
                Change
              </button>
            )}
          </div>
          {!tag && (
            <div className="merchant-quick">
              {(onlyKind
                ? [...options.values()].slice(0, 4)
                : [
                    "swiggy",
                    "blinkit",
                    onBills ? shortcut.id : "bescom",
                    "staff-salary",
                  ].flatMap((id) => options.get(id) ?? [])
              ).map((m) => (
                <button type="button" key={tagKey(m)} onClick={() => pick(m)}>
                  <MerchantIcon tag={m} />
                  {m.id === "swiggy-instamart" ? "Instamart" : m.name}
                </button>
              ))}
            </div>
          )}
          {failed && (
            <small>
              Merchant list unavailable.{" "}
              <button type="button" onClick={() => refresh(retry + 1)}>
                Retry
              </button>
            </small>
          )}
        </>
      )}
      {open && (
        <Sheet label={label} close={() => show(false)}>
          <Row>
            <h2>{label}</h2>
            <button
              type="button"
              aria-label="Close merchant picker"
              onClick={() => show(false)}
            >
              <X />
            </button>
          </Row>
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
              }
            }}
          />
          {!onlyKind && (
            <span className="select-box merchant-category">
              <select
                aria-label="Filter by category"
                value={section}
                onChange={(e) => changeSection(e.target.value)}
              >
                <option value="">All categories</option>
                {[...sections].sort().map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </span>
          )}
          <div className="merchant-options" key={section + ":" + q}>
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
            {!matches.length && !items && !failed && (
              <ListSkeleton
                label="Loading merchants…"
                count={6}
                amount={false}
              />
            )}
            {!matches.length && (items || failed) && (
              <small>
                {failed ? "Merchant list unavailable" : "No matching merchants"}
              </small>
            )}
            {fallback && (
              <button type="button" onClick={() => pick(fallback)}>
                <MerchantIcon tag={fallback} />
                Use Other
              </button>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
