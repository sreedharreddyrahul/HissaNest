import { createHash } from "node:crypto";
import { z } from "zod";

export type Google = { clientId: string; clientSecret: string };
export function googleConfig(): Google | undefined {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } =
    process.env;
  if (clientId && clientSecret) return { clientId, clientSecret };
}

export function authorize(
  config: Google,
  origin: string,
  state: string,
  verifier: string,
) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: origin + "/",
    response_type: "code",
    scope: "openid email",
    prompt: "select_account",
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  return url.href;
}

export async function googleSubject(
  config: Google,
  origin: string,
  code: string,
  verifier: string,
) {
  const token = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(7000),
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "authorization_code",
      redirect_uri: origin + "/",
      code,
      code_verifier: verifier,
    }),
  });
  if (!token.ok) return null;
  const { access_token } = z
    .object({ access_token: z.string().min(1) })
    .parse(await token.json());
  // Use the authenticated UserInfo endpoint. Never trust a client-provided email or ID.
  const identity = await fetch(
    "https://openidconnect.googleapis.com/v1/userinfo",
    {
      headers: { Authorization: "Bearer " + access_token },
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    },
  );
  if (!identity.ok) return null;
  const { sub } = z
    .object({ sub: z.string().min(1).max(255) })
    .parse(await identity.json());
  return "google:" + sub;
}
