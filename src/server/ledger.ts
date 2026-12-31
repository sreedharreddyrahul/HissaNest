import { allocate } from "../domain/splits.ts";
import { validSalaryEdit } from "./staff-data.ts";
import { randomUUID } from "node:crypto";
import { applyCredit, lockPayments, record } from "./settlements.ts";
import type { Mutation } from "../contracts/nest.ts";
import type { Query } from "./db.ts";
import {
  balances,
  plan,
  fixed,
  indiaToday,
  lastDay,
  type Expense,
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
export async function mutate(
  q: Query,
  b: Mutation,
  me: { id: string; isAdmin: boolean },
  check: (value: unknown, status?: number) => void,
  target?: { id: string; edit: boolean },
) {
  const args = [b.stay, b.month];
  if (
    b.action === "settle" ||
    b.action === "recordPayment" ||
    b.action === "finalize"
  )
    await lockPayments(q, b.stay);
  if (b.action === "settle" || b.action === "recordPayment")
    return record(
      q,
      b,
      me.id,
      check,
      b.action === "recordPayment" && b.expenses.length
        ? await readExpenses(q, args)
        : [],
    );
  await q(
    'INSERT INTO "StayMonth" ("stayId",month) VALUES ($1,$2) ON CONFLICT DO NOTHING',
    args,
  );
  const lock = await q(
    `UPDATE "StayMonth" SET revision=revision+1 WHERE "stayId"=$1 AND month=$2 AND revision=$3 AND status='OPEN' RETURNING revision`,
    [...args, b.revision],
  );
  check(lock.length, 409);
  // An edit or deletion must never reopen a removed participant’s balance.
  const replacing =
    b.action === "removeExpense" ? b.expense : target?.edit ? target.id : null;
  const editing =
    b.action === "setExpenseMerchant"
      ? b.expense
      : target?.edit
        ? target.id
        : null;
  if (editing)
    check(
      !(
        await q(
          'SELECT 1 FROM "BillPayment" WHERE "stayId"=$1 AND month=$2 AND expense=$3',
          [...args, editing],
        )
      ).length,
      409,
    );
  if (replacing) {
    if (b.action === "expense")
      check(
        await validSalaryEdit(
          q,
          b.stay,
          b.month,
          replacing,
          b.amount,
          b.kind,
          b.date,
        ),
        409,
      );
    const archived = await q(
      `SELECT 1 FROM "ExpenseShare" s JOIN "MembershipPeriod" p USING ("stayId","memberId")
      JOIN "StayMember" m ON m."stayId"=s."stayId" AND m.id=s."memberId"
      WHERE s."stayId"=$1 AND s.month=$2 AND s."expenseId"=$3 AND m."accountId" IS NULL AND p."endsOn" IS NOT NULL LIMIT 1`,
      [...args, replacing],
    );
    check(!archived.length, 409);
  }
  const merchantId = "merchant" in b ? b.merchant.id : null;
  if (b.action === "expense" || b.action === "setExpenseMerchant") {
    const [listed] = await q(
      'SELECT "suggestedKind" FROM "Merchant" WHERE id=$1 AND active FOR SHARE',
      [merchantId],
    );
    check(
      listed && (b.action !== "expense" || b.kind === listed.suggestedKind),
      400,
    );
    if (b.action === "setExpenseMerchant") {
      const updated = await q(
        'UPDATE "Expense" SET "merchantId"=$5,"merchantName"=NULL WHERE kind=$6 AND "stayId"=$1 AND month=$2 AND id=$3 AND "payerId"=$4 AND "approvedAt" IS NOT NULL RETURNING id',
        [...args, b.expense, me.id, merchantId, listed.suggestedKind],
      );
      check(updated.length);
      return {};
    }
  }
  if (b.action === "expense") {
    check(
      b.date.slice(0, 7) === b.month.slice(0, 7) && b.date <= indiaToday(),
      400,
    );
    const eligible = await q(
      `SELECT "memberId" AS id,responsibility FROM "MembershipPeriod" p WHERE "stayId"=$1 AND "startsOn"<=$2 AND ("endsOn" IS NULL OR ("endsOn">=$2 AND EXISTS (SELECT 1 FROM "StayMember" m WHERE m."stayId"=$1 AND m.id=p."memberId" AND m."accountId" IS NOT NULL)))`,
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
            .filter((p) => p.responsibility !== "GUEST")
            .map((p) => p.id)
            .sort()
            .join(),
        409,
      );
    const { shares, error } = allocate(b.amount, ids, b.split);
    check(!error, 400);
    const id = target?.id ?? randomUUID();
    const values = [
      ...args,
      id,
      me.id,
      b.title,
      b.kind,
      fixed(b.kind) && !b.split ? "OWNERS_EQUAL" : "MANUAL",
      b.amount,
      b.date,
      merchantId,
    ];
    if (target?.edit) {
      const updated = await q(
        `UPDATE "Expense" SET title=$5,kind=$6,rule=$7,"amountPaise"=$8,"startsOn"=$9,"endsOn"=$9,"merchantId"=$10,"merchantName"=NULL
        WHERE "stayId"=$1 AND month=$2 AND id=$3 AND "payerId"=$4 AND "approvedAt" IS NOT NULL RETURNING id`,
        values,
      );
      check(updated.length);
      await q(
        'DELETE FROM "ExpenseShare" WHERE "stayId"=$1 AND month=$2 AND "expenseId"=$3',
        [...args, id],
      );
    } else {
      await q(
        `INSERT INTO "Expense" ("stayId",month,id,"payerId",title,kind,rule,"amountPaise","startsOn","endsOn","approvedAt","merchantId")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,now(),$10)`,
        values,
      );
    }
    await q(
      `INSERT INTO "ExpenseShare" SELECT $1,$2,$3,s.key::uuid,s.value::bigint FROM jsonb_each_text($4::jsonb) s`,
      [...args, id, JSON.stringify(shares)],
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
    await applyCredit(q, b.stay);
  }
  return {};
}
