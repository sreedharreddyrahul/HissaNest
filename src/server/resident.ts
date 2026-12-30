import type { Query } from "./db.ts";
import { indiaToday } from "../domain/ledger.ts";
// Serialize resident-only operations with membership changes and admin transfers.
export async function resident(
  q: Query,
  stay: string,
  account: string,
  check: (ok: unknown, status?: number) => asserts ok,
  read = false,
) {
  const today = indiaToday();
  await q(
    'SELECT id FROM "Stay" WHERE id=$1 FOR ' + (read ? "SHARE" : "UPDATE"),
    [stay],
  );
  const [me] = await q(
    `SELECT m.id,m."isAdmin" FROM "StayMember" m JOIN "MembershipPeriod" p ON m."stayId"=p."stayId" AND p."memberId"=m.id WHERE m."stayId"=$1 AND m."accountId"=$2 AND p.responsibility='MEMBER' AND $3::date BETWEEN p."startsOn" AND coalesce(p."endsOn",'infinity'::date)`,
    [stay, account, today],
  );
  check(me);
  return { id: me.id as string, isAdmin: me.isAdmin as boolean };
}
