import type { Query } from "./db.ts";
import { indiaToday } from "../domain/ledger.ts";

// Only return the caller's private limit, and the shared limit for residents.
export async function getBudgets(
  q: Query,
  stay: string,
  month: string,
  member: string,
  guest: boolean,
) {
  const limits = await q(
    `SELECT DISTINCT ON ("memberId") "memberId", "limitPaise"::float8 AS amount, recurring
    FROM "Budget" WHERE "stayId"=$1 AND ("memberId"=$2 OR ("memberId" IS NULL AND NOT $4::boolean))
    AND (month=$3 OR (recurring AND month<$3))
    ORDER BY "memberId",recurring,month DESC`,
    [stay, member, month, guest],
  );
  // Require spending in each of the last three completed months for this scope.
  const [avg] = await q(
    `WITH bills AS (
    SELECT s.month,s."expenseId",count(*) AS people,sum(s."amountPaise") AS amount,
      sum(s."amountPaise") FILTER (WHERE s."memberId"=$2) AS mine
    FROM "ExpenseShare" s
    JOIN "Expense" e ON e."stayId"=s."stayId" AND e.month=s.month AND e.id=s."expenseId"
    WHERE s."stayId"=$1 AND s."amountPaise">0 AND e."approvedAt" IS NOT NULL
      AND s.month >= $3::date - interval '3 months' AND s.month < $3::date
      AND (NOT $4::boolean OR s."memberId"=$2)
    GROUP BY s.month,s."expenseId"
  ), totals AS (
    SELECT month,sum(amount) FILTER (WHERE people>1) AS shared,sum(mine) AS personal FROM bills GROUP BY month
  ) SELECT CASE WHEN count(shared)=3 THEN round(avg(shared))::float8 END AS shared,
           CASE WHEN count(personal)=3 THEN round(avg(personal))::float8 END AS personal FROM totals`,
    [stay, member, [month, indiaToday().slice(0, 7) + "-01"].sort()[0], guest],
  );
  function resolve(id: string | null, suggestion: number | null) {
    const row = limits.find((r) => r.memberId === id);
    return {
      limitPaise: row?.amount ?? null,
      recurring: row?.recurring ?? true,
      suggestedPaise:
        suggestion && suggestion <= 1_000_000_000_000 ? suggestion : null,
    };
  }
  return {
    ...(!guest && { Nest: resolve(null, avg.shared) }),
    Personal: resolve(member, avg.personal),
  };
}

export async function setBudget(
  q: Query,
  stay: string,
  member: string | null,
  month: string,
  recurring: boolean,
  amount: number | null,
) {
  const key = [stay, member, month];
  // Choosing a new default also replaces any override for its starting month.
  if (recurring)
    await q(
      `DELETE FROM "Budget" WHERE "stayId"=$1 AND "memberId" IS NOT DISTINCT FROM $2::uuid AND month=$3 AND NOT recurring`,
      key,
    );
  await q(
    `INSERT INTO "Budget" ("stayId","memberId",month,recurring,"limitPaise") VALUES($1,$2,$3,$4,$5)
    ON CONFLICT ("stayId","memberId",month,recurring) DO UPDATE SET "limitPaise"=EXCLUDED."limitPaise"`,
    [...key, recurring, amount],
  );
}
