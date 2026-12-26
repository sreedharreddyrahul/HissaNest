import type { Query } from "./db.js";

export async function pruneAudit(q: Query, asOf?: Date) {
  const [result] = await q(
    `WITH expired AS (
       DELETE FROM hissanest.audit_event
       WHERE happened < (
         date_trunc('month', COALESCE($1::timestamptz, CURRENT_TIMESTAMP)
           AT TIME ZONE 'Asia/Kolkata') - interval '1 month'
       ) AT TIME ZONE 'Asia/Kolkata'
       RETURNING 1
     )
     SELECT count(*)::int AS deleted FROM expired`,
    [asOf ?? null],
  );
  return result.deleted as number;
}
