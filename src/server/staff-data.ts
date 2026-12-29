import type { Query } from "./db.ts";
import { statement } from "../domain/staff.ts";
import { type Staff } from "../contracts/staff.ts";

export async function readStaff(
  q: Query,
  stay: string,
  month: string,
  id?: string,
  details = false,
  allPeriods = false,
): Promise<Staff[]> {
  const rows = await q(
    `SELECT n.id,n.profile,n.start_date::text AS start,n.end_date::text AS end,n.version,
 CASE WHEN $4 THEN n.photo END AS photo,
 COALESCE((SELECT json_agg(json_build_object('month',r.month,'amount',r.amount,'adjustment',r.adjustment) ORDER BY r.month DESC)
 FROM "StaffSalary" r WHERE r."stayId"=$1 AND r.staff=n.id),'[]') salaries,
 COALESCE((SELECT json_agg(json_build_object('period',p.period,'amount',e."amountPaise",'payer',m."displayName",'date',e."startsOn",'method',p.method,'expense',p.expense) ORDER BY e."startsOn" DESC)
 FROM "StaffPayment" p JOIN "Expense" e ON e."stayId"=p."stayId" AND e.month=p.month AND e.id=p.expense
 JOIN "StayMember" m ON m."stayId"=e."stayId" AND m.id=e."payerId" WHERE p."stayId"=$1 AND p.staff=n.id AND ($5 OR $4 OR p.period=$2)),'[]') payments,
 COALESCE((SELECT json_object_agg(a.day,a.status) FROM "StaffAttendance" a WHERE $4 AND a."stayId"=$1 AND a.staff=n.id AND a.day>=$2::date AND a.day<$2::date+interval '1 month'),'{}') attendance
 FROM "NestStaff" n WHERE n."stayId"=$1 AND ($3::uuid IS NULL OR n.id=$3) ORDER BY n.end_date NULLS FIRST,n.profile->>'name'`,
    [stay, month, id ?? null, details, allPeriods],
  );
  for (const row of rows)
    if (row.photo) row.photo = Buffer.from(row.photo).toString("base64");
  return rows as Staff[];
}

// Edits through Expenses must preserve the salary link and its outstanding limit.
export async function validSalaryEdit(
  q: Query,
  stay: string,
  month: string,
  id: string,
  amount: number,
  kind: string,
  date: string,
) {
  const [link] = await q(
    `SELECT p.staff,p.period::text,e.kind,e."amountPaise" AS old FROM "StaffPayment" p JOIN "Expense" e ON e."stayId"=p."stayId" AND e.month=p.month AND e.id=p.expense WHERE p."stayId"=$1 AND p.month=$2 AND p.expense=$3`,
    [stay, month, id],
  );
  if (!link) return true;
  const [staff] = await readStaff(q, stay, link.period, link.staff);
  return (
    date >= staff.start &&
    kind === link.kind &&
    amount <= statement(staff, link.period).pending + Number(link.old)
  );
}
