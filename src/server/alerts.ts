import { billAlerts, coveredElsewhere, scheduledBills } from "./bill-data.ts";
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

// Count without writing occurrences, reading photos or loading payment histories.
// Include ungenerated bills and due salaries even before the daily job runs.
export async function alertCount(q: Query, stay: string, today: string) {
  const [row] = await q(
    `WITH scheduled("stayId",bill,period,profile,due,amount) AS (${scheduledBills}),
    occurrences AS (
      SELECT "stayId",bill,period,profile,due FROM "BillOccurrence" WHERE "stayId"=$1 AND due<=$2::date+3
      UNION ALL
      SELECT "stayId",bill,period,profile,due FROM scheduled s WHERE due<=$2::date+3 AND NOT EXISTS (
        SELECT FROM "BillOccurrence" x WHERE x."stayId"=s."stayId" AND x.bill=s.bill AND x.period=s.period)
    ), unpaid AS (
      SELECT FROM occurrences o WHERE NOT ${coveredElsewhere}
        AND NOT EXISTS (SELECT FROM "BillPayment" p WHERE p."stayId"=$1 AND p.bill=o.bill AND p.period=o.period)
      UNION ALL
      SELECT FROM "NestStaff" n
      CROSS JOIN LATERAL generate_series(
        greatest(n."alertsFrom",date_trunc('month',n.start_date::timestamp)::date)::timestamp,
        least(n.end_date,$2::date)::timestamp, interval '1 month') AS dates(m)
      JOIN LATERAL (
        SELECT amount FROM "StaffSalary" r WHERE r."stayId"=$1 AND r.staff=n.id
        AND (r.month=m::date OR (NOT r.adjustment AND r.month<m::date))
        ORDER BY r.month DESC,r.adjustment DESC LIMIT 1
      ) rate ON true
      WHERE n."stayId"=$1 AND n.start_date<=$2::date
        AND least(m::date+(n.profile->>'due')::int-1,(m+interval '1 month')::date-1)<=$2::date
        AND rate.amount>coalesce((SELECT sum(e."amountPaise") FROM "StaffPayment" p
          JOIN "Expense" e ON e."stayId"=p."stayId" AND e.month=p.month AND e.id=p.expense
          WHERE p."stayId"=$1 AND p.staff=n.id AND p.period=m::date),0)
    ) SELECT count(*)::int AS count FROM unpaid`,
    [stay, today],
  );
  return { count: row.count as number };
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
  if (persist && stale.size) {
    const items = [...stale.values()];
    await q(
      `DELETE FROM "NestAlert" a
       USING unnest($2::uuid[], $3::date[]) AS s(reference, period)
       WHERE a."stayId"=$1 AND a.kind='salary'
         AND a.reference=s.reference AND a.period=s.period`,
      [stay, items.map((a) => a.reference), items.map((a) => a.period)],
    );
  }
  return result;
}

export async function refreshAlerts(tx: Transaction) {
  const stays = await tx((q) =>
    q(
      'SELECT DISTINCT "stayId" FROM "NestStaff" UNION SELECT "stayId" FROM "RecurringBill"',
    ),
  );
  let next = 0;
  const workers = Array.from(
    { length: Math.min(4, stays.length) },
    async () => {
      while (next < stays.length) {
        const { stayId } = stays[next++];
        await tx(async (q) => {
          await q('SELECT id FROM "Stay" WHERE id=$1 FOR UPDATE', [stayId]);
          await reconcileAlerts(q, stayId);
        });
      }
    },
  );
  await Promise.all(workers);
}
