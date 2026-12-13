import { postgres } from "../src/server/db.js";
import { service } from "../src/server/service.js";
let handle: ReturnType<typeof service>;
export default {
  async fetch(request: Request) {
    const { APP_ORIGIN, PRISMA_CONNECTION_STRING, SIGNUP_CODE } = process.env;
    if (
      !APP_ORIGIN ||
      !PRISMA_CONNECTION_STRING ||
      !SIGNUP_CODE ||
      SIGNUP_CODE.length < 32 ||
      !APP_ORIGIN.startsWith("https://") ||
      new URL(request.url).origin !== APP_ORIGIN
    )
      return new Response(null, { status: 503 });
    handle ??= service(
      postgres(PRISMA_CONNECTION_STRING).tx,
      APP_ORIGIN,
      SIGNUP_CODE,
    );
    return handle(request);
  },
};
