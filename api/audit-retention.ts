import { createHash, timingSafeEqual } from "node:crypto";
import { refreshAlerts } from "../src/server/alerts.js";
import { postgres } from "../src/server/db.js";
import { pruneMcp } from "../src/server/issuer.js";
import { pruneAudit, pruneAuthState } from "../src/server/retention.js";

const digest = (value: string) => createHash("sha256").update(value).digest();

let db: ReturnType<typeof postgres> | undefined;
export default {
  async fetch(request: Request) {
    const { CRON_SECRET, APP_ORIGIN, PRISMA_CONNECTION_STRING } = process.env;
    if (request.method !== "GET") return new Response(null, { status: 405 });
    const authorization = request.headers.get("authorization");
    if (
      !CRON_SECRET ||
      !authorization ||
      !timingSafeEqual(digest(authorization), digest(`Bearer ${CRON_SECRET}`))
    )
      return new Response(null, { status: 401 });
    if (!PRISMA_CONNECTION_STRING || !APP_ORIGIN?.startsWith("https://") ||
        new URL(request.url).origin !== APP_ORIGIN)
      return new Response(null, { status: 503 });

    db ??= postgres(PRISMA_CONNECTION_STRING);
    const deleted = await db.tx(async (q) => {
      const audit = await pruneAudit(q);
      await pruneAuthState(q);
      return audit;
    });
    await refreshAlerts(db.tx);
    // Optional gateway maintenance must never roll back core cleanup or reminders.
    await db.tx(pruneMcp);
    return Response.json({ deleted }, { headers: { "Cache-Control": "no-store" } });
  },
};
