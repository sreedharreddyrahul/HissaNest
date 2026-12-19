import type { Mutation, View } from "../contracts/stay.ts";
import { outstanding, splitBreakdown } from "../domain/settlements.ts";
import type { Expense } from "../domain/ledger.ts";
import type { Query } from "./db.ts";

export async function readTransfers(q: Query, args: string[]) {
  return (await q(
    `SELECT b."debtorId" AS "from", b."creditorId" AS "to", b."amountPaise"::float8 AS amount, pending=0 AS paid,
 CASE WHEN pending=0 THEN to_char(latest,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS "settledAt",
 coalesce((SELECT json_agg(json_build_object('amount',p."appliedPaise",'surplus',p.surplus,'expenses',p.expenses,'origin',p.origin,
 'at',to_char(p.at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY p.at,p.id)
 FROM "Settlement" p WHERE (p."stayId",p.month,p."debtorId",p."creditorId")=(b."stayId",b.month,b."debtorId",b."creditorId")),'[]') AS receipts
 FROM "SettlementBalance" b WHERE b."stayId"=$1 AND b.month=$2 ORDER BY b."debtorId",b."creditorId"`,
    args,
  )) as View["transfers"];
}

// Serialize payments and finalization in a Stay, including credit crossing months.
export async function lockPayments(q: Query, stay: string) {
  await q('SELECT id FROM "Stay" WHERE id=$1 FOR UPDATE', [stay]);
}

async function refreshStatement(
  q: Query,
  stay: string,
  month: string,
  from: string,
) {
  const args = [stay, month, from];
  await q(
    `UPDATE "Statement" SET "settledAt"=(now() AT TIME ZONE 'UTC')
 WHERE "stayId"=$1 AND month=$2 AND "memberId"=$3 AND "settledAt" IS NULL
 AND NOT EXISTS (SELECT FROM "SettlementBalance" WHERE "stayId"=$1 AND month=$2 AND "debtorId"=$3 AND pending>0)`,
    args,
  );
  await q(
    'UPDATE "StayMonth" SET revision=revision+1 WHERE "stayId"=$1 AND month=$2',
    args.slice(0, 2),
  );
}

export async function applyCredit(q: Query, stay: string) {
  const credits = await q(
    `SELECT id, month::text AS origin,"debtorId","creditorId",remaining::float8 AS amount FROM "Settlement"
 WHERE "stayId"=$1 AND remaining>0 ORDER BY month,at,id`,
    [stay],
  );
  for (const c of credits) {
    const rows = await q(
      `SELECT month::text AS target,pending::float8 AS due FROM "SettlementBalance"
 WHERE "stayId"=$1 AND month>$2 AND "debtorId"=$3 AND "creditorId"=$4 AND pending>0 ORDER BY month`,
      [stay, c.origin, c.debtorId, c.creditorId],
    );
    let left = c.amount;
    for (const row of rows) {
      const applied = Math.min(left, row.due);
      await q(
        `INSERT INTO "Settlement" ("stayId",month,"debtorId","creditorId","appliedPaise",origin)
 VALUES ($1,$2,$3,$4,$5,$6)`,
        [stay, row.target, c.debtorId, c.creditorId, applied, c.origin],
      );
      await refreshStatement(q, stay, row.target, c.debtorId);
      left -= applied;
      if (!left) break;
    }
    if (left !== c.amount)
      await q('UPDATE "Settlement" SET remaining=$2 WHERE id=$1', [c.id, left]);
  }
}

export async function record(
  q: Query,
  b: Extract<Mutation, { action: "recordPayment" | "settle" }>,
  me: string,
  check: (value: unknown, status?: number) => void,
  expenses: Expense[],
) {
  const args = [b.stay, b.month];
  const mine = (await readTransfers(q, args)).filter((t) => t.from === me);
  check(mine.length);
  const chosen =
    b.action === "recordPayment" ? mine.filter((t) => t.to === b.to) : mine;
  check(chosen.length);
  const [m] = await q(
    `SELECT revision FROM "StayMonth" WHERE "stayId"=$1 AND month=$2 AND status='FINALIZED'`,
    args,
  );
  check(m);
  if (b.action === "settle" && mine.every((t) => t.paid)) return {};
  check(m.revision === b.revision, 409);
  const ids = b.action === "recordPayment" ? b.expenses : [];
  if (ids.length) {
    const selected = splitBreakdown(expenses, me).filter(
      (r) => r.due > 0 && ids.includes(r.expense.id),
    );
    check(selected.length === ids.length, 400);
    const cleared = new Set(
      mine.flatMap((t) => t.receipts.flatMap((r) => r.expenses)),
    );
    check(!ids.some((id) => cleared.has(id)), 409);
    check(
      b.action === "recordPayment" &&
        b.amount === selected.reduce((s, r) => s + r.due, 0),
      400,
    );
  }
  for (const t of chosen) {
    if (t.paid) {
      check(b.action === "settle", 409);
      continue;
    }
    const due = outstanding(t);
    const amount = b.action === "recordPayment" ? b.amount : due;
    const surplus = Math.max(0, amount - due);
    check(!ids.length || !surplus, 400);
    await q(
      `INSERT INTO "Settlement" ("stayId",month,"debtorId","creditorId","appliedPaise",surplus,remaining,expenses)
 VALUES ($1,$2,$3,$4,$5,$6,$6,$7)`,
      [...args, me, t.to, amount - surplus, surplus, ids],
    );
  }
  await refreshStatement(q, b.stay, b.month, me);
  await applyCredit(q, b.stay);
  return {};
}
