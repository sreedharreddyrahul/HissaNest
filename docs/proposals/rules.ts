// Executable examples for the proposed rules. Each character is a local day
// in the selected billing interval. "-" means outside membership.
type Resident = { id: string; role: string; days: string };
type Rule = "OWNERS_EQUAL" | "PRESENT_ON_DATE" | "PERSON_DAYS" | "MANUAL";
export function propose(people: Resident[], rule: Rule, paise: number) {
  if (
    !Number.isSafeInteger(paise) ||
    paise <= 0 ||
    !people.length ||
    new Set(people.map((p) => p.id)).size !== people.length
  )
    throw Error("Invalid expense");
  const length = people[0].days.length;
  if (!length || length > 31 || (rule === "PRESENT_ON_DATE" && length !== 1))
    throw Error("Invalid interval");
  let review = rule === "MANUAL";
  const weights = people
    .map(({ id, role, days }) => {
      if (
        role.length !== length ||
        days.length !== length ||
        /[^OM-]/.test(role) ||
        /[^HA?-]/.test(days) ||
        [...role].some((c, i) => (c === "-") !== (days[i] === "-"))
      )
        throw Error("Invalid membership");
      if (rule === "OWNERS_EQUAL") {
        if (role.includes("O") && role !== "O".repeat(length)) review = true;
        return { id, w: Number(role.includes("O")) };
      }
      if (days.includes("?")) review = true;
      return { id, w: days.split("H").length - 1 };
    })
    .filter((p) => p.w);
  if (review || !weights.length) return null;
  const total = BigInt(weights.reduce((sum, p) => sum + p.w, 0));
  const shares = weights
    .map(({ id, w }) => {
      const n = BigInt(paise) * BigInt(w);
      return { id, amount: Number(n / total), rem: Number(n % total) };
    })
    .sort((a, b) => b.rem - a.rem || a.id.localeCompare(b.id, "en"));
  const left = paise - shares.reduce((sum, p) => sum + p.amount, 0);
  return Object.fromEntries(
    shares.map((p, i) => [p.id, p.amount + Number(i < left)]),
  );
}

type Statement = { member: string; net: number; settledAt: string | null };
export function markPaid(
  row: Statement,
  actor: string,
  finalized: boolean,
  now: string,
) {
  if (!finalized || actor !== row.member || row.net >= 0)
    throw Error("Not eligible");
  return { ...row, settledAt: row.settledAt ?? now };
}
