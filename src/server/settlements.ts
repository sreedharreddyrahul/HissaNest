import type { Mutation, View } from "../contracts/nest.ts";
import { indiaToday } from "../domain/ledger.ts";
import {
  openingDate,
  outstanding,
  splitBreakdown,
} from "../domain/settlements.ts";
import type { Expense } from "../domain/ledger.ts";
import type { Query } from "./db.ts";

export async function readTransfers(q: Query, args: string[], viewer?: string) {
  return (await q(
    `SELECT b."debtorId" AS "from", b."creditorId" AS "to", b."amountPaise"::float8 AS amount,
 EXISTS(SELECT 1 FROM "StayMember" linked WHERE linked."stayId"=b."stayId" AND linked.id=b."creditorId" AND linked."accountId" IS NOT NULL) AS "recipientReady", pending=0 AS paid,
 CASE WHEN pending=0 THEN to_char(latest,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS "settledAt",
 coalesce((SELECT json_agg((CASE WHEN p."debtorId"=$3::uuid AND p.origin IS NULL AND p.surplus=p.remaining AND EXISTS(SELECT FROM "StayMember" x WHERE x."stayId"=p."stayId" AND x.id=p."creditorId" AND x."accountId" IS NOT NULL) THEN jsonb_build_object('reversibleId',p.id) ELSE '{}'::jsonb END)||jsonb_build_object('amount',p."appliedPaise",'surplus',p.surplus,'expenses',p.expenses,'origin',p.origin,
 'at',to_char(p.at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY p.at,p.id)
 FROM "Settlement" p WHERE (p."stayId",p.month,p."debtorId",p."creditorId")=(b."stayId",b.month,b."debtorId",b."creditorId")),'[]') AS receipts
 FROM "SettlementBalance" b WHERE b."stayId"=$1 AND b.month=$2 ORDER BY b."debtorId",b."creditorId"`,
    [...args, viewer ?? null],
  )) as View["transfers"];
}

// Serialize payments and window changes in a Nest, including credit crossing months.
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
 WHERE "stayId"=$1 AND month=$2 AND "memberId"=$3 AND "settledAt" IS NULL AND "netPaise"<0
 AND NOT EXISTS (SELECT FROM "SettlementBalance" WHERE "stayId"=$1 AND month=$2 AND "debtorId"=$3 AND pending>0)`,
    args,
  );
  await q(
    'UPDATE "StayMonth" SET revision=revision+1 WHERE "stayId"=$1 AND month=$2',
    args.slice(0, 2),
  );
}

export async function windowState(q: Query, stay: string, month: string) {
  const [row] = await q(
    `SELECT s."settlementDay",s."showDirectBalances",l.revision,l.status,l."openedOn"::text AS opened,l."directMethod" AS pinned
 FROM "Stay" s LEFT JOIN "StayMonth" l ON l."stayId"=s.id AND l.month=$2 WHERE s.id=$1`,
    [stay, month],
  );
  const locked = row.status === "FINALIZED";
  const opensOn = openingDate(month, row.settlementDay, row.opened);
  return {
    revision: row.revision ?? 0,
    locked,
    opensOn,
    settlementOpen: locked || indiaToday() >= opensOn,
    settlementDay: row.settlementDay,
    showDirectBalances: row.showDirectBalances,
    direct: !locked && (row.pinned ?? row.showDirectBalances),
    methodFixed: locked || row.pinned != null,
  };
}

export async function outstandingMonths(
  q: Query,
  stay: string,
  member: string,
) {
  const rows = await q(
    `SELECT b.month::text AS month, l.status, l."openedOn"::text AS opened, s."settlementDay",
        sum(CASE WHEN "debtorId"=$2 THEN pending ELSE 0 END)::float8 AS "owedPaise",
        sum(CASE WHEN "creditorId"=$2 THEN pending ELSE 0 END)::float8 AS "receivablePaise"
       FROM "SettlementBalance" b JOIN "StayMonth" l USING ("stayId",month)
       JOIN "Stay" s ON s.id=b."stayId"
       WHERE b."stayId"=$1 AND pending>0 AND ("debtorId"=$2 OR "creditorId"=$2)
       GROUP BY b.month,l.status,l."openedOn",s."settlementDay" ORDER BY b.month`,
    [stay, member],
  );
  const today = indiaToday();
  return rows
    .filter(
      (r) =>
        r.status === "FINALIZED" ||
        today >= openingDate(r.month, r.settlementDay, r.opened),
    )
    .map(({ month, owedPaise, receivablePaise }) => ({
      month,
      owedPaise,
      receivablePaise,
    }));
}

export async function rebuild(q: Query, stay: string, month: string) {
  await q("SELECT rebuild_settlements($1,$2)", [stay, month]);
}
async function pin(q: Query, stay: string, month: string) {
  await q(
    `UPDATE "StayMonth" l SET "directMethod"=s."showDirectBalances" FROM "Stay" s WHERE s.id=l."stayId" AND s.id=$1 AND l.month=$2 AND l.status='OPEN' AND l."directMethod" IS NULL`,
    [stay, month],
  );
}
export async function applyCredit(q: Query, stay: string) {
  await q("SELECT allocate_existing_credit($1)", [stay]);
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
  const m = await windowState(q, b.stay, b.month);
  check(m.settlementOpen, 409);
  const missing = await q(
    `SELECT FROM "StayMember" WHERE "stayId"=$1 AND id=ANY($2::uuid[]) AND "accountId" IS NULL`,
    [b.stay, chosen.map((t) => t.to)],
  );
  check(!missing.length, 409);
  if (b.action === "settle" && mine.every((t) => t.paid)) return {};
  check(m.revision === b.revision, 409);
  const ids = b.action === "recordPayment" ? b.expenses : [];
  if (ids.length) {
    const selected = splitBreakdown(expenses, me).filter(
      (r) =>
        r.due > 0 &&
        (!m.direct ||
          (b.action === "recordPayment" && r.expense.payer === b.to)) &&
        ids.includes(r.expense.id),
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
    check(amount <= due, 400);
    await q(
      `INSERT INTO "Settlement" ("stayId",month,"debtorId","creditorId","appliedPaise",expenses)
 VALUES ($1,$2,$3,$4,$5,$6)`,
      [...args, me, t.to, amount, ids],
    );
  }
  await pin(q, b.stay, b.month);
  if (!m.locked) await rebuild(q, b.stay, b.month);
  await refreshStatement(q, b.stay, b.month, me);
  await applyCredit(q, b.stay);
  return {};
}
