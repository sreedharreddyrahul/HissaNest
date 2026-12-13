import { googleConfig } from "../src/server/google.js";
import { postgres } from "../src/server/db.js";
import { service } from "../src/server/service.js";
let handle: ReturnType<typeof service>;
export default {
  async fetch(request: Request) {
    const { APP_ORIGIN, PRISMA_CONNECTION_STRING } = process.env;
    if (
      !APP_ORIGIN ||
      !PRISMA_CONNECTION_STRING ||
      !APP_ORIGIN.startsWith("https://") ||
      new URL(request.url).origin !== APP_ORIGIN
    )
      return new Response(null, { status: 503 });
    handle ??= service(
      postgres(PRISMA_CONNECTION_STRING).tx,
      APP_ORIGIN,
      googleConfig(),
    );
    return handle(request);
  },
};
