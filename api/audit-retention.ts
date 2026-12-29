import { refreshAlerts } from "../src/server/alerts.js";
import { postgres } from "../src/server/db.js";
import { pruneAudit } from "../src/server/retention.js";

let db: ReturnType<typeof postgres> | undefined;
export default {
  async fetch(request: Request) {
    const { CRON_SECRET, APP_ORIGIN, PRISMA_CONNECTION_STRING } = process.env;
    if (request.method !== "GET") return new Response(null, { status: 405 });
    if (!CRON_SECRET || request.headers.get("authorization") !== `Bearer ${CRON_SECRET}`)
      return new Response(null, { status: 401 });
    if (!PRISMA_CONNECTION_STRING || !APP_ORIGIN?.startsWith("https://") ||
        new URL(request.url).origin !== APP_ORIGIN)
      return new Response(null, { status: 503 });

    db ??= postgres(PRISMA_CONNECTION_STRING);
    const deleted = await db.tx(pruneAudit);
    await refreshAlerts(db.tx);
    return Response.json({ deleted }, { headers: { "Cache-Control": "no-store" } });
  },
};
