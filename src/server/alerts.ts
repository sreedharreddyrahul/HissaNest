import { billAlerts } from "./bill-data.ts";
import type { SalaryAlert } from "../contracts/staff.ts";
import { indiaToday } from "../domain/ledger.ts";
import { period, statement } from "../domain/staff.ts";
import type { Query, Transaction } from "./db.ts";
import { readStaff } from "./staff-data.ts";

function shift(month: string, delta: number) {
  const d = new Date(month);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 10);
}

// Caller holds the Stay write lock. Only the lifecycle is persisted. Salary and
// payments remain authoritative even after an expense is corrected or unlinked.
export async function reconcileAlerts(
  q: Query,
  stay: string,
  today = indiaToday(),
) {
  const bills = await billAlerts(q, stay, today);
  const salaries = await salaryAlerts(q, stay, today, true);
  return [...salaries, ...bills].sort(
    (a, b) =>
      Number(a.resolved) - Number(b.resolved) ||
      (a.resolved ? b.due.localeCompare(a.due) : a.due.localeCompare(b.due)),
  );
}
export async function salaryAlerts(
  q: Query,
  stay: string,
  today: string,
  persist = false,
) {
  const month = period(today);
  const floors = await q(
    'SELECT id,"alertsFrom"::text AS first FROM "NestStaff" WHERE "stayId"=$1',
    [stay],
  );
  if (!floors.length) return [];
  const first = new Map<string, string>(floors.map((r) => [r.id, r.first]));
  const existing = await q(
    `SELECT reference,period::text,due::text,("resolvedAt" AT TIME ZONE 'Asia/Kolkata')::date::text AS resolved
 FROM "NestAlert" WHERE "stayId"=$1 AND kind='salary'`,
    [stay],
  );
  const stale = new Map(existing.map((a) => [a.reference + a.period, a]));
  const result: SalaryAlert[] = [];
  const cutoff = shift(month, -1);
  for (const person of await readStaff(
    q,
    stay,
    month,
    undefined,
    false,
    true,
  )) {
    const start = [period(person.start), first.get(person.id)!].sort()[1];
    const end = person.end && person.end < today ? period(person.end) : month;
    for (let m = start; m <= end; m = shift(m, 1)) {
      const key = person.id + m,
        old = stale.get(key);
      const { paid, pending, deadline } = statement(person, m, today);
      const resolved = pending <= 0;
      // An advance payment never generated a reminder. Expired history stays gone.
      if (
        resolved
          ? !old || (old.resolved && old.resolved < cutoff)
          : deadline > today
      )
        continue;
      stale.delete(key);
      const due = resolved ? old!.due : deadline;
      if (persist && (!old || old.due !== due || !!old.resolved !== resolved))
        await q(
          `INSERT INTO "NestAlert" ("stayId",kind,reference,period,due,"resolvedAt")
 VALUES ($1,'salary',$2,$3,$4,CASE WHEN $5 THEN now() END)
 ON CONFLICT ("stayId",kind,reference,period) DO UPDATE SET
 due=excluded.due,"resolvedAt"=excluded."resolvedAt","updatedAt"=now()`,
          [stay, person.id, m, due, resolved],
        );
      result.push({
        kind: "salary",
        staff: person.id,
        name: person.profile.name,
        roles: person.profile.roles,
        period: m,
        due,
        paid,
        pending,
        resolved,
        daysLate: Math.max(0, (Date.parse(today) - Date.parse(due)) / 86400000),
      });
    }
  }
  if (persist)
    for (const a of stale.values())
      await q(
        `DELETE FROM "NestAlert" WHERE "stayId"=$1 AND kind='salary' AND reference=$2 AND period=$3`,
        [stay, a.reference, a.period],
      );
  return result;
}

export async function refreshAlerts(tx: Transaction) {
  const stays = await tx((q) =>
    q(
      'SELECT DISTINCT "stayId" FROM "NestStaff" UNION SELECT "stayId" FROM "RecurringBill"',
    ),
  );
  for (const { stayId } of stays)
    await tx(async (q) => {
      await q('SELECT id FROM "Stay" WHERE id=$1 FOR UPDATE', [stayId]);
      await reconcileAlerts(q, stayId);
    });
}
