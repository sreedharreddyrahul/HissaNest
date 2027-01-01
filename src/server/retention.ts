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

export async function pruneAuthState(q: Query) {
  const counts = { sessions: 0, challenges: 0, throttles: 0, invites: 0 };
  const tables = [
    ["Session", "sessions"],
    ["Challenge", "challenges"],
    ["Throttle", "throttles"],
    ["Invite", "invites"],
  ] as const;
  for (const [table, key] of tables) {
    const [result] = await q(
      `WITH expired AS (
         DELETE FROM hissanest."${table}"
         WHERE expires < now()
         RETURNING 1
       )
       SELECT count(*)::int AS deleted FROM expired`,
    );
    counts[key] = result.deleted as number;
  }
  return counts;
}
