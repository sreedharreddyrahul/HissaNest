import type { Query } from "./db.ts";
import type { BillAlert } from "../contracts/bills.ts";

// Only static SQL expressions are supplied here. The account stays text so
// leading zeros and punctuation survive normalization.
function connection(
  profile: "r.profile" | "$2::jsonb" | "o.profile" | "paid.profile",
) {
  const account = `lower(regexp_replace(${profile}->>'account','[[:space:]]','','g'))`;
  const name = `lower(btrim(${profile}->>'name'))`;
  return `ROW(${profile}->>'merchant', ${account},
 CASE WHEN ${profile}->>'merchant'='electricity' OR ${account}='' THEN ${name} ELSE '' END)`;
}

export const duplicateSchedule = `SELECT 1 FROM "RecurringBill" r
 WHERE r."stayId"=$1 AND NOT r.archived AND r.id IS DISTINCT FROM $3::uuid
 AND ${connection("r.profile")} = ${connection("$2::jsonb")} LIMIT 1`;

// Archived and legacy schedules can share a cycle. A paid sibling covers
// the connection until its expense is unlinked or removed.
export const coveredElsewhere = `(o.profile->>'account' <> '' AND EXISTS (
 SELECT FROM "BillPayment" bp JOIN "BillOccurrence" paid USING ("stayId",bill,period)
 WHERE bp."stayId"=o."stayId" AND bp.period=o.period AND bp.bill<>o.bill
 AND ${connection("paid.profile")} = ${connection("o.profile")}))`;

// Always add intervals to the original date so February never shifts March.
export const scheduledBills = ` SELECT "stayId",id,date_trunc('month',d)::date,profile,d::date,(profile->>'amount')::int
 FROM "RecurringBill" r CROSS JOIN LATERAL (
 SELECT (profile->>'first')::date + make_interval(months=>n*(profile->>'interval')::int) d
 FROM generate_series(0, greatest(0,((extract(year from $2::date)-extract(year from (profile->>'first')::date))*12+
 extract(month from $2::date)-extract(month from (profile->>'first')::date)+1)::int)/(profile->>'interval')::int) n
 ) dates WHERE "stayId"=$1 AND NOT archived`;
export async function billsNeedGeneration(
  q: Query,
  stay: string,
  today: string,
) {
  const [row] = await q(
    `SELECT EXISTS (
       SELECT 1 FROM (${scheduledBills}) s("stayId",bill,period,profile,due,amount)
       WHERE NOT EXISTS (
         SELECT 1 FROM "BillOccurrence" o
         WHERE o."stayId"=s."stayId" AND o.bill=s.bill AND o.period=s.period
       )
     ) AS needed`,
    [stay, today],
  );
  return Boolean(row?.needed);
}

export async function generateBills(q: Query, stay: string, today: string) {
  await q(
    `INSERT INTO "BillOccurrence" ("stayId",bill,period,profile,due,amount)
 ${scheduledBills}
 ON CONFLICT DO NOTHING`,
    [stay, today],
  );
}

export async function billAlerts(q: Query, stay: string, today: string) {
  await generateBills(q, stay, today);
  await q(
    `DELETE FROM "NestAlert" a WHERE "stayId"=$1 AND kind='bill' AND
 (("resolvedAt" AT TIME ZONE 'Asia/Kolkata')::date < date_trunc('month',$2::date)-interval '1 month'
 OR NOT EXISTS(SELECT FROM "BillOccurrence" o WHERE o."stayId"=a."stayId" AND o.bill=a.reference AND o.period=a.period AND o.due <= $2::date+3))`,
    [stay, today],
  );
  const rows = await q(
    `WITH reminders AS (
 SELECT o."stayId",o.bill,o.period,o.due,o.amount,o.profile->>'name' AS name,p.expense IS NOT NULL AS resolved,a."resolvedAt",a.due AS previous
 FROM "BillOccurrence" o LEFT JOIN "BillPayment" p USING ("stayId",bill,period)
 LEFT JOIN "NestAlert" a ON a."stayId"=o."stayId" AND a.kind='bill' AND a.period=o.period AND a.reference=o.bill
 WHERE o."stayId"=$1 AND o.due <= $2::date+3 AND (p.expense IS NULL OR a.reference IS NOT NULL) AND (p.expense IS NOT NULL OR NOT ${coveredElsewhere})
 ), saved AS (
 INSERT INTO "NestAlert" ("stayId",kind,reference,period,due,"resolvedAt")
 SELECT "stayId",'bill',bill,period,due,CASE WHEN resolved THEN now() END FROM reminders
 WHERE previous IS DISTINCT FROM due OR resolved <> ("resolvedAt" IS NOT NULL)
 ON CONFLICT ("stayId",kind,reference,period) DO UPDATE SET due=excluded.due,"resolvedAt"=excluded."resolvedAt","updatedAt"=now()
 ) SELECT 'bill' AS kind,bill,period::text,due::text,name,amount,resolved FROM reminders`,
    [stay, today],
  );
  return rows as BillAlert[];
}
