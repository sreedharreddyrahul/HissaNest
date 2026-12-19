import type { Mutation } from "../contracts/stay.ts";
import type { Query } from "./db.ts";
import {
  balances,
  plan,
  equal,
  fixed,
  indiaToday,
  lastDay,
  type Expense,
  type Transfer,
} from "../domain/ledger.ts";
export async function readExpenses(q: Query, args: string[]) {
  const rows = await q(
    `SELECT e.id,e.title,e.kind,e."payerId" AS payer,e."startsOn"::text AS date,e."amountPaise"::int AS amount,
 CASE WHEN e."merchantId" IS NOT NULL THEN (SELECT json_build_object('id',m.id,'name',m.name,'iconKey',m."iconKey") FROM "Merchant" m WHERE m.id=e."merchantId")
 WHEN e."merchantName" IS NOT NULL THEN json_build_object('id',null,'name',e."merchantName",'iconKey',null) END AS merchant,
 json_object_agg(s."memberId",s."amountPaise") AS shares FROM "Expense" e JOIN "ExpenseShare" s ON s."stayId"=e."stayId" AND s.month=e.month AND s."expenseId"=e.id
 WHERE e."stayId"=$1 AND e.month=$2 AND e."approvedAt" IS NOT NULL GROUP BY e."stayId",e.month,e.id ORDER BY e."startsOn" DESC,e."approvedAt" DESC,e.id`,
    args,
  );
  return rows as Expense[];
}
export async function readTransfers(q: Query, args: string[]) {
  return (await q(
    `SELECT i."debtorId" AS "from", i."creditorId" AS "to", i."amountPaise"::float8 AS amount, s."settledAt" IS NOT NULL AS paid FROM "PaymentInstruction" i JOIN "Statement" s ON i."stayId"=s."stayId" AND i.month=s.month AND s."memberId"=i."debtorId" WHERE i."stayId"=$1 AND i.month=$2 ORDER BY i."debtorId", i."creditorId"`,
    args,
  )) as Transfer[];
}
export async function mutate(
  q: Query,
  b: Mutation,
  me: { id: string; isAdmin: boolean },
  check: (value: unknown, status?: number) => void,
) {
  const args = [b.stay, b.month];
  if (b.action === "settle") {
    const paid = await q(
      `UPDATE "Statement" s SET "settledAt"=coalesce("settledAt",now()) FROM "StayMonth" m WHERE m."stayId"=$1 AND m.month=$2 AND m.status='FINALIZED' AND s."stayId"=m."stayId" AND s.month=m.month AND s."memberId"=$3 AND s."netPaise"<0 RETURNING s."memberId"`,
      [...args, me.id],
    );
    check(paid.length);
    return {};
  }
  await q(
    'INSERT INTO "StayMonth" ("stayId",month) VALUES ($1,$2) ON CONFLICT DO NOTHING',
    args,
  );
  const lock = await q(
    `UPDATE "StayMonth" SET revision=revision+1 WHERE "stayId"=$1 AND month=$2 AND revision=$3 AND status='OPEN' RETURNING revision`,
    [...args, b.revision],
  );
  check(lock.length, 409);
  let merchantId: string | null = null,
    merchantName: string | null = null;
  if ("merchant" in b && b.merchant) {
    if ("id" in b.merchant) {
      merchantId = b.merchant.id;
      check(
        (
          await q('SELECT 1 FROM "Merchant" WHERE id=$1 AND active', [
            merchantId,
          ])
        ).length,
        400,
      );
    } else {
      const [known] = await q(
        'SELECT id FROM "Merchant" WHERE lower(name)=lower($1) AND active',
        [b.merchant.name],
      );
      if (known) merchantId = known.id;
      else merchantName = b.merchant.name;
    }
  }
  if (b.action === "setExpenseMerchant") {
    const updated = await q(
      'UPDATE "Expense" SET "merchantId"=$5,"merchantName"=$6 WHERE "stayId"=$1 AND month=$2 AND id=$3 AND "payerId"=$4 AND "approvedAt" IS NOT NULL RETURNING id',
      [...args, b.expense, me.id, merchantId, merchantName],
    );
    check(updated.length);
    return {};
  }
  if (b.action === "expense") {
    check(
      b.date.slice(0, 7) === b.month.slice(0, 7) && b.date <= indiaToday(),
      400,
    );
    const eligible = await q(
      `SELECT "memberId" AS id,responsibility FROM "MembershipPeriod" WHERE "stayId"=$1 AND "startsOn"<=$2 AND ("endsOn" IS NULL OR "endsOn">=$2)`,
      [b.stay, b.date],
    );
    const ids = [...new Set(b.participants)].sort();
    check(
      eligible.some((p) => p.id === me.id) &&
        ids.every((id) => eligible.some((p) => p.id === id)),
      403,
    );
    check(ids.length === b.participants.length && b.amount >= ids.length, 400);
    if (fixed(b.kind))
      check(
        ids.join() ===
          eligible
            .filter((p) => p.responsibility === "OWNER")
            .map((p) => p.id)
            .sort()
            .join(),
        409,
      );
    const shares = equal(b.amount, ids);
    await q(
      `WITH new_expense AS (INSERT INTO "Expense" ("stayId",month,"payerId",title,kind,rule,"amountPaise","startsOn","endsOn","approvedAt","merchantId","merchantName") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,now(),$10,$11) RETURNING id,"stayId",month)
 INSERT INTO "ExpenseShare" SELECT e."stayId",e.month,e.id,s.key::uuid,s.value::bigint FROM new_expense e CROSS JOIN jsonb_each_text($9::jsonb) s`,
      [
        ...args,
        me.id,
        b.title,
        b.kind,
        fixed(b.kind) ? "OWNERS_EQUAL" : "MANUAL",
        b.amount,
        b.date,
        JSON.stringify(shares),
        merchantId,
        merchantName,
      ],
    );
  } else if (b.action === "removeExpense") {
    const params = [...args, b.expense];
    const own = await q(
      'SELECT 1 FROM "Expense" WHERE "stayId"=$1 AND month=$2 AND id=$3 AND "payerId"=$4',
      [...params, me.id],
    );
    check(own.length);
    await q(
      'DELETE FROM "ExpenseShare" WHERE "stayId"=$1 AND month=$2 AND "expenseId"=$3',
      params,
    );
    await q(
      'DELETE FROM "Expense" WHERE "stayId"=$1 AND month=$2 AND id=$3',
      params,
    );
  } else {
    check(me.isAdmin);
    check(lastDay(b.month) <= indiaToday(), 400);
    const expenses = await readExpenses(q, args);
    check(expenses.length, 400);
    const net = balances(expenses);
    const transfers = plan(net);
    const inactive = await q(
      'SELECT id FROM "StayMember" WHERE "stayId"=$1 AND "accountId" IS NULL',
      [b.stay],
    );
    check(!inactive.some((p) => net.get(p.id)), 409);
    await q(
      `INSERT INTO "Statement" ("stayId",month,"memberId","netPaise") SELECT $1,$2,key::uuid,value::bigint FROM jsonb_each_text($3::jsonb)`,
      [...args, JSON.stringify(Object.fromEntries(net))],
    );
    await q(
      `INSERT INTO "PaymentInstruction" SELECT $1,$2,(t->>'from')::uuid,(t->>'to')::uuid,(t->>'amount')::bigint FROM jsonb_array_elements($3::jsonb) t`,
      [...args, JSON.stringify(transfers)],
    );
    await q(
      `UPDATE "StayMonth" SET status='FINALIZED',"finalizedAt"=now() WHERE "stayId"=$1 AND month=$2`,
      args,
    );
  }
  return {};
}
