import { reviewChange, writeScopes } from "./changes.ts";
import OAuth from "@node-oauth/oauth2-server";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Transaction, Query } from "./db.ts";
import { execute, scopes, ToolError } from "./tools.ts";
const client = "hissanest-inspector-dev",
  resource = "https://hissanest-mcp-dev.vercel.app/mcp";
const redirects = [
  "http://localhost:6274/oauth/callback",
  "http://localhost:6274/oauth/callback/debug",
  "http://127.0.0.1:6274/oauth/callback",
  "http://127.0.0.1:6274/oauth/callback/debug",
];
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const opaque = z.string().regex(/^[\w-]{43}$/);
const auth = (supported: string[]) =>
  z.object({
    client_id: z.literal(client),
    redirect_uri: z.string().refine((s) => redirects.includes(s)),
    response_type: z.literal("code"),
    resource: z.literal(resource),
    state: z.string().min(1).max(512),
    code_challenge_method: z.literal("S256"),
    code_challenge: opaque,
    scope: z
      .string()
      .default(scopes.join(" "))
      .transform((s) => s.split(" "))
      .refine((xs) => xs.every((s) => supported.includes(s))),
  });
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const bad = (status = 400, error = "invalid_request") =>
  reply({ error }, status);
function fields(params: URLSearchParams) {
  if (new Set(params.keys()).size !== params.size) throw new SyntaxError();
  return Object.fromEntries(params);
}
async function redeem(q: Query, b: Record<string, string>) {
  if (
    b.grant_type !== "authorization_code" ||
    b.client_id !== client ||
    b.resource !== resource ||
    !redirects.includes(b.redirect_uri) ||
    !opaque.safeParse(b.code).success ||
    !b.code_verifier
  )
    return bad();
  const [row] = await q(
    "UPDATE mcp_grant SET code=NULL WHERE code=$1 AND resource=$2 AND client=$3 AND expires>now() RETURNING *",
    [hash(b.code), resource, client],
  );
  if (!row) return bad(400, "invalid_grant");
  const model: OAuth.AuthorizationCodeModel = {
    async getClient() {
      return {
        id: client,
        grants: ["authorization_code"],
        redirectUris: redirects,
      };
    },
    async getAuthorizationCode() {
      return {
        authorizationCode: b.code,
        user: { id: row.account },
        client: { id: client, grants: ["authorization_code"] },
        redirectUri: row.redirect,
        expiresAt: row.expires,
        scope: row.scopes,
        codeChallenge: row.challenge,
        codeChallengeMethod: "S256",
      };
    },
    async revokeAuthorizationCode() {
      return true;
    },
    async generateAccessToken() {
      return random();
    },
    async saveToken(token, c, user) {
      return { ...token, accessToken: token.accessToken, client: c, user };
    },
    async getAccessToken() {
      return false;
    },
    async saveAuthorizationCode() {
      return false;
    },
  };
  const oauth = new OAuth({
    model,
    requirePKCE: true,
    accessTokenLifetime: 600,
  });
  const request = new OAuth.Request({
    method: "POST",
    headers: {
      "content-length": String(
        Buffer.byteLength(new URLSearchParams(b).toString()),
      ),
      "content-type": "application/x-www-form-urlencoded",
    },
    query: {},
    body: b,
  });
  const token = await oauth
    .token(request, new OAuth.Response())
    .catch(() => null);
  if (!token) return bad(400, "invalid_grant");
  await q(
    "UPDATE mcp_grant SET access=$2,expires=now()+interval '10 minutes' WHERE id=$1",
    [row.id, hash(token.accessToken)],
  );
  return reply({
    access_token: token.accessToken,
    token_type: "Bearer",
    expires_in: 600,
    scope: row.scopes.join(" "),
  });
}
export function issuer(
  tx: Transaction,
  origin: string,
  verifier: string,
  writes = process.env.MCP_WRITES_ENABLED === "true",
) {
  const supported = writes ? [...scopes, ...writeScopes] : scopes;
  return async (req: Request) => {
    try {
      const url = new URL(req.url),
        path = url.pathname;
      if (
        origin !== "https://hissanest-dev.vercel.app" ||
        url.origin !== origin ||
        !/^[a-f0-9]{64}$/.test(verifier)
      )
        return bad(503);
      if (
        req.method === "GET" &&
        path === "/.well-known/oauth-authorization-server"
      )
        return reply({
          issuer: origin,
          authorization_endpoint: origin + "/oauth/authorize",
          token_endpoint: origin + "/oauth/token",
          revocation_endpoint: origin + "/oauth/revoke",
          scopes_supported: supported,
          code_challenge_methods_supported: ["S256"],
          grant_types_supported: ["authorization_code"],
          response_types_supported: ["code"],
          token_endpoint_auth_methods_supported: ["none"],
        });
      if (req.method !== "POST") return bad(405);
      const raw = await req.text();
      if (Buffer.byteLength(raw) > 65536) return bad(413);
      const type = req.headers.get("content-type")?.split(";")[0];
      if (path === "/oauth/token" || path === "/oauth/revoke") {
        if (type !== "application/x-www-form-urlencoded") return bad();
        const b = fields(new URLSearchParams(raw));
        if (path === "/oauth/token") return await tx((q) => redeem(q, b));
        if (b.client_id !== client || !b.token) return bad();
        await tx((q) =>
          q(
            "DELETE FROM mcp_grant WHERE access=$1 AND client=$2 AND resource=$3",
            [hash(b.token), client, resource],
          ),
        );
        return reply({});
      }
      if (type !== "application/json") return bad();
      const b = JSON.parse(raw);
      if (path === "/oauth/exchange" || path === "/api/internal/mcp/v1") {
        const secret = req.headers
          .get("authorization")
          ?.match(/^Bearer ([\w-]+)$/)?.[1];
        if (
          !secret ||
          !timingSafeEqual(Buffer.from(hash(secret)), Buffer.from(verifier))
        )
          return bad(401);
        if (path === "/oauth/exchange") {
          if (
            !opaque.safeParse(b.token).success ||
            b.resource !== resource ||
            !z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .safeParse(b.digest).success
          )
            return bad(401);
          return await tx(async (q) => {
            const [g] = await q(
              "UPDATE mcp_grant SET last_used=now() WHERE access=$1 AND resource=$2 AND expires>now() RETURNING id",
              [hash(b.token), resource],
            );
            if (!g) return bad(401);
            const [rate] = await q(
              `INSERT INTO "Throttle" VALUES ($1,1,now()+interval '1 minute') ON CONFLICT(hash) DO UPDATE SET hits=CASE WHEN "Throttle".expires<now() THEN 1 ELSE "Throttle".hits+1 END,expires=CASE WHEN "Throttle".expires<now() THEN excluded.expires ELSE "Throttle".expires END RETURNING hits`,
              [hash("mcp:" + g.id)],
            );
            if (rate.hits > 120) return bad(429);
            const ticket = random();
            await q(
              "INSERT INTO mcp_ticket VALUES($1,$2,$3,now()+interval '30 seconds')",
              [hash(ticket), g.id, b.digest],
            );
            return reply({ ticket });
          });
        }
        const { ticket, operation } = z
          .object({
            ticket: opaque,
            operation: z.object({
              name: z.string(),
              args: z.record(z.string(), z.unknown()),
            }),
          })
          .parse(b);
        return await tx(async (q) => {
          await q("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
          const [grant] = await q(
            "DELETE FROM mcp_ticket t USING mcp_grant g WHERE t.hash=$1 AND t.digest=$2 AND t.expires>now() AND t.grant_id=g.id AND g.resource=$3 AND g.expires>now() RETURNING g.id,g.account,g.scopes,g.stays",
            [hash(ticket), hash(JSON.stringify(operation)), resource],
          );
          if (!grant) return bad(401);
          try {
            return reply(
              await execute(
                q,
                {
                  id: grant.id,
                  account: grant.account,
                  scopes: grant.scopes,
                  stays: grant.stays,
                },
                operation.name,
                operation.args,
                writes,
              ),
            );
          } catch (e) {
            if (e instanceof ToolError)
              return reply({
                code: e.message,
                message: "Cannot perform this operation.",
                retryable: e.message === "UNAVAILABLE",
              });
            throw e;
          }
        });
      }
      if (
        path !== "/oauth/consent" ||
        req.headers.get("origin") !== origin ||
        req.headers.get("x-hissanest") !== "1"
      )
        return bad(403);
      const sid = req.headers
        .get("cookie")
        ?.match(/(?:^|;\s*)__Host-sid=([^;]+)/)?.[1];
      if (!sid) return bad(401);
      return await tx(async (q) => {
        const [user] = await q(
          `SELECT "accountId" AS account FROM "Session" s JOIN "Account" a ON a.id=s."accountId" WHERE s.hash=$1 AND s.expires>now() AND a.subject LIKE 'google:%' FOR UPDATE OF s`,
          [hash(origin + "|" + sid)],
        );
        if (!user) return bad(401);
        await q("DELETE FROM mcp_grant WHERE expires<now()");
        await q("DELETE FROM mcp_ticket WHERE expires<now()");
        if (writes && ["review", "approve", "reject"].includes(b.action))
          return reply(
            await reviewChange(
              q,
              user.account,
              resource,
              z.uuid().parse(b.id),
              b.action,
            ),
          );
        if (b.action === "disconnect") {
          await q("DELETE FROM mcp_grant WHERE account=$1 AND id=$2", [
            user.account,
            z.uuid().parse(b.id),
          ]);
          return reply({});
        }
        if (b.action === "connections")
          return reply(
            await q(
              "SELECT id,client,scopes,stays,expires,last_used FROM mcp_grant WHERE account=$1 AND resource=$2 AND access IS NOT NULL",
              [user.account,resource],
            ),
          );
        const params = auth(supported).parse(
          fields(new URLSearchParams(z.string().parse(b.query))),
        );
        const choices = await q(
          'SELECT s.id,s.name,m."displayName" AS resident FROM "Stay" s JOIN "StayMember" m ON m."stayId"=s.id WHERE m."accountId"=$1',
          [user.account],
        );
        if (b.action === "preview")
          return reply({
            choices,
            scopes: params.scope,
            redirect: params.redirect_uri,
          });
        const redirect = new URL(params.redirect_uri);
        redirect.searchParams.set("state", params.state);
        if (b.action === "deny")
          redirect.searchParams.set("error", "access_denied");
        else {
          if (b.action !== "allow") return bad();
          const selected = z.array(z.uuid()).min(1).parse(b.stays);
          if (!selected.every((id) => choices.some((c) => c.id === id)))
            return bad(403);
          const code = random();
          await q(
            "INSERT INTO mcp_grant(account,client,resource,scopes,stays,challenge,redirect,code,expires) VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '60 seconds')",
            [
              user.account,
              client,
              resource,
              params.scope,
              selected,
              params.code_challenge,
              params.redirect_uri,
              hash(code),
            ],
          );
          redirect.searchParams.set("code", code);
        }
        return reply({ url: redirect.href });
      });
    } catch (e) {
      if (e instanceof ToolError) return bad(403);
      if (e instanceof SyntaxError || e instanceof z.ZodError) return bad();
      return bad(503, "temporarily_unavailable");
    }
  };
}
