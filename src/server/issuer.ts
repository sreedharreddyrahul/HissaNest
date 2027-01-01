import {
  BodyTooLargeError,
  clientIpHash,
  isRecord,
  readBodyText,
} from "./http.ts";
import { resourceOperation } from "./resources.ts";
import { reviewChange, writeScopes } from "./changes.ts";
import OAuth from "@node-oauth/oauth2-server";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Transaction, Query } from "./db.ts";
import { execute, scopes, ToolError } from "./tools.ts";
export const mcpOrigins = new Map([
  [
    "https://hissanest-dev.vercel.app",
    "https://hissanest-mcp-dev.vercel.app/mcp",
  ],
  ["https://hissanest.vercel.app", "https://hissanest-mcp.vercel.app/mcp"],
]);
const redirects = [
  "http://localhost:6274/oauth/callback",
  "http://localhost:6274/oauth/callback/debug",
  "http://127.0.0.1:6274/oauth/callback",
  "http://127.0.0.1:6274/oauth/callback/debug",
];
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const opaque = z.string().regex(/^[\w-]{43}$/);
const auth = (supported: string[], resource: string) =>
  z.object({
    client_id: z.string().min(1).max(100),
    redirect_uri: z.string().max(512),
    response_type: z.literal("code"),
    resource: z.literal(resource).default(resource),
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
const callback = z
  .string()
  .max(512)
  .refine((s) => {
    if (
      s === "https://claude.ai/api/mcp/auth_callback" ||
      s === "https://chatgpt.com/connector_platform_oauth_redirect"
    )
      return true;
    if (
      !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):[0-9]{1,5}(?:\/[A-Za-z0-9_./~-]*)?$/.test(
        s,
      )
    )
      return false;
    try {
      const u = new URL(s);
      return Number(u.port) >= 1024 && (u.href === s || u.href === s + "/");
    } catch {
      return false;
    }
  });
const registration = z.object({
  client_name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\p{C}]+$/u)
    .default("MCP client"),
  redirect_uris: z.array(callback).min(1).max(8),
  token_endpoint_auth_method: z.literal("none").default("none"),
  grant_types: z
    .array(z.enum(["authorization_code", "refresh_token"]))
    .refine((xs) => xs.includes("authorization_code"))
    .default(["authorization_code", "refresh_token"]),
  response_types: z.array(z.literal("code")).min(1).default(["code"]),
});
async function throttle(q: Query, key: string, max: number) {
  const [limit] = await q(
    `INSERT INTO "Throttle" VALUES ($1,1,now()+interval '1 minute') ON CONFLICT(hash) DO UPDATE SET hits=CASE WHEN "Throttle".expires<now() THEN 1 ELSE "Throttle".hits+1 END,expires=CASE WHEN "Throttle".expires<now() THEN excluded.expires ELSE "Throttle".expires END RETURNING hits`,
    [key],
  );
  return limit.hits <= max;
}
export async function pruneMcp(q: Query) {
  // A dynamic registration can be reused long after the last grant expires.
  const [tables] =
    await q(`SELECT to_regclass('hissanest.mcp_ticket') IS NOT NULL
    AND to_regclass('hissanest.mcp_grant') IS NOT NULL
    AND EXISTS (SELECT FROM information_schema.columns WHERE table_schema='hissanest'
      AND table_name='mcp_grant' AND column_name='refresh_until') AS ready`);
  if (!tables.ready) return { tickets: 0, grants: 0 };
  const [tickets] = await q(
    "WITH expired AS (DELETE FROM hissanest.mcp_ticket WHERE expires<now() RETURNING 1) SELECT count(*)::int AS n FROM expired",
  );
  const [grants] = await q(
    "WITH expired AS (DELETE FROM hissanest.mcp_grant WHERE expires<now() AND (access IS NULL OR coalesce(refresh_until,expires)<now()) RETURNING 1) SELECT count(*)::int AS n FROM expired",
  );
  return { tickets: tickets.n, grants: grants.n };
}
async function register(q: Query, input: unknown, ipHash: string) {
  const parsed = registration.safeParse(input);
  if (!parsed.success) return bad(400, "invalid_client_metadata");
  const data = parsed.data;
  if (
    !(await throttle(q, `oauth-reg:${ipHash}`, 60)) ||
    !(await throttle(q, "oauth-reg-global", 300))
  )
    return bad(429);
  const client_id = "hn-" + random();
  await q(
    "INSERT INTO mcp_client(id,label,redirects,can_refresh) VALUES($1,$2,$3,$4)",
    [
      client_id,
      data.client_name,
      data.redirect_uris,
      data.grant_types.includes("refresh_token"),
    ],
  );
  return reply({ ...data, client_id }, 201);
}
async function registrationFor(q: Query, id: string, resource: string) {
  if (
    id ===
    (resource === "https://hissanest-mcp.vercel.app/mcp"
      ? "hissanest-inspector"
      : "hissanest-inspector-dev")
  )
    return { label: "MCP Inspector", redirects, can_refresh: true };
  const [row] = await q(
    "SELECT label,redirects,can_refresh FROM mcp_client WHERE id=$1",
    [id],
  );
  return row;
}
async function issue(q: Query, row: Record<string, any>, access: string) {
  const refresh = row.refresh_until ? random() : undefined;
  const [current] = await q(
    `UPDATE mcp_grant SET access=$2,refresh_hash=$3,expires=least(now()+interval '10 minutes',coalesce(refresh_until,'infinity'::timestamptz)) WHERE id=$1 RETURNING floor(extract(epoch from expires-now()))::int AS lifetime`,
    [row.id, hash(access), refresh ? hash(refresh) : null],
  );
  return reply({
    access_token: access,
    refresh_token: refresh,
    token_type: "Bearer",
    expires_in: current.lifetime,
    scope: row.scopes.join(" "),
  });
}
async function rotate(q: Query, b: Record<string, string>, resource: string) {
  if (
    !b.client_id ||
    !opaque.safeParse(b.refresh_token).success ||
    (b.resource !== undefined && b.resource !== resource)
  )
    return bad();
  const digest = hash(b.refresh_token);
  const [row] = await q(
    "SELECT * FROM mcp_grant WHERE refresh_hash=$1 AND client=$2 AND resource=$3 AND refresh_until>now() FOR UPDATE",
    [digest, b.client_id, resource],
  );
  if (!row) {
    // Reuse of an already exchanged credential invalidates its entire grant.
    await q(
      "DELETE FROM mcp_grant g USING mcp_spent s WHERE s.grant_id=g.id AND s.digest=$1 AND g.client=$2 AND g.resource=$3",
      [digest, b.client_id, resource],
    );
    return bad(400, "invalid_grant");
  }
  if (b.scope && b.scope !== row.scopes.join(" "))
    return bad(400, "invalid_scope");
  await q("INSERT INTO mcp_spent VALUES ($1,$2)", [digest, row.id]);
  await q("DELETE FROM mcp_ticket WHERE grant_id=$1", [row.id]);
  return issue(q, row, random());
}
async function redeem(q: Query, b: Record<string, string>, resource: string) {
  if (b.grant_type === "refresh_token") return rotate(q, b, resource);
  const client = b.client_id;
  if (!client) return bad();
  const registered = await registrationFor(q, client, resource);
  if (!registered) return bad(400, "invalid_client");
  const redirects: string[] = registered.redirects;
  if (
    b.grant_type !== "authorization_code" ||
    (b.resource !== undefined && b.resource !== resource) ||
    !redirects.includes(b.redirect_uri) ||
    !opaque.safeParse(b.code).success ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(b.code_verifier ?? "")
  )
    return bad();
  const [row] = await q(
    "UPDATE mcp_grant SET code=NULL WHERE code=$1 AND resource=$2 AND client=$3 AND expires>now() RETURNING *",
    [hash(b.code), resource, client],
  );
  if (!row || row.redirect !== b.redirect_uri) return bad(400, "invalid_grant");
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
  return issue(q, row, token.accessToken);
}
export function issuer(
  tx: Transaction,
  origin: string,
  verifier: string,
  writes = process.env.MCP_WRITES_ENABLED === "true",
) {
  const resource = mcpOrigins.get(origin);
  const reads = [
    ...scopes,
    "reports:read",
    "history:read",
    "bills:read",
    "staff:read",
    "staff:salary:read",
    "staff:attendance:read",
    "alerts:read",
    "budgets:read",
  ];
  const supported = writes ? [...reads, ...writeScopes] : reads;
  return async (req: Request) => {
    try {
      const url = new URL(req.url),
        path = url.pathname;
      if (
        !resource ||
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
          authorization_response_iss_parameter_supported: true,
          authorization_endpoint: origin + "/oauth/authorize",
          registration_endpoint: origin + "/oauth/register",
          token_endpoint: origin + "/oauth/token",
          revocation_endpoint: origin + "/oauth/revoke",
          scopes_supported: supported,
          code_challenge_methods_supported: ["S256"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          response_types_supported: ["code"],
          token_endpoint_auth_methods_supported: ["none"],
        });
      if (req.method !== "POST") return bad(405);
      const raw = await readBodyText(req, 65536);
      const ipHash = clientIpHash(req);
      const type = req.headers.get("content-type")?.split(";")[0];
      if (path === "/oauth/token" || path === "/oauth/revoke") {
        if (type !== "application/x-www-form-urlencoded") return bad();
        const b = fields(new URLSearchParams(raw));
        if (path === "/oauth/token")
          return await tx(async (q) => {
            if (!(await throttle(q, `oauth-token:${ipHash}`, 120)))
              return bad(429);
            return redeem(q, b, resource);
          });
        if (!b.client_id || !b.token) return bad();
        return await tx(async (q) => {
          if (!(await throttle(q, `oauth-revoke:${ipHash}`, 60)))
            return bad(429);
          await q(
            "DELETE FROM mcp_grant WHERE (access=$1 OR refresh_hash=$1) AND client=$2 AND resource=$3",
            [hash(b.token), b.client_id, resource],
          );
          return reply({});
        });
      }
      if (type !== "application/json") return bad();
      const b: unknown = JSON.parse(raw);
      if (!isRecord(b)) return bad();
      if (path === "/oauth/register")
        return await tx((q) => register(q, b, ipHash));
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
              "SELECT id, (last_used IS NULL OR last_used < now() - interval '60 seconds') AS touch FROM mcp_grant WHERE access=$1 AND resource=$2 AND expires>now()",
              [hash(b.token as string), resource],
            );
            if (!g) return bad(401);
            if (g.touch)
              await q(
                "UPDATE mcp_grant SET last_used=now() WHERE id=$1 AND (last_used IS NULL OR last_used < now() - interval '60 seconds')",
                [g.id],
              );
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
              kind: z.literal("resource").optional(),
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
            const access = {
              id: grant.id,
              account: grant.account,
              scopes: grant.scopes,
              stays: grant.stays,
            };
            if (operation.kind === "resource")
              return reply(
                await resourceOperation(
                  q,
                  access,
                  operation.name,
                  operation.args,
                ),
              );
            return reply(
              await execute(
                q,
                access,
                operation.name,
                operation.args,
                writes ? origin : false,
              ),
            );
          } catch (e) {
            if (e instanceof ToolError)
              return reply({
                code: e.message,
                message: e.hint ?? "Cannot perform this operation.",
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
        await q(
          "DELETE FROM mcp_grant WHERE expires<now() AND (access IS NULL OR coalesce(refresh_until,expires)<now())",
        );
        await q("DELETE FROM mcp_ticket WHERE expires<now()");
        if (
          writes &&
          typeof b.action === "string" &&
          ["review", "approve", "reject"].includes(b.action)
        )
          return reply(
            await reviewChange(
              q,
              user.account,
              resource,
              origin,
              z.uuid().parse(b.id),
              b.action as "review" | "approve" | "reject",
              typeof b.invitation === "string" ? b.invitation : undefined,
            ),
          );
        if (b.action === "restrict") {
          const id = z.uuid().parse(b.id);
          const reduced = z
            .array(z.string())
            .min(1)
            .max(supported.length)
            .parse(b.scopes);
          const [changed] = await q(
            "UPDATE mcp_grant SET scopes=$3 WHERE id=$1 AND account=$2 AND $3::text[] <@ scopes AND access IS NOT NULL AND resource=$4 RETURNING id",
            [id, user.account, [...new Set(reduced)], resource],
          );
          if (!changed) return bad(403);
          await q("DELETE FROM mcp_ticket WHERE grant_id=$1", [id]);
          return reply({});
        }
        if (b.action === "disconnect") {
          await q(
            "DELETE FROM mcp_grant WHERE account=$1 AND id=$2 AND resource=$3",
            [user.account, z.uuid().parse(b.id), resource],
          );
          return reply({});
        }
        if (b.action === "connections")
          return reply(
            await q(
              "SELECT id,client,scopes,stays,coalesce(refresh_until,expires) AS expires,last_used,redirect,(SELECT label FROM mcp_client c WHERE c.id=mcp_grant.client) AS label FROM mcp_grant WHERE account=$1 AND resource=$2 AND access IS NOT NULL",
              [user.account, resource],
            ),
          );
        const params = auth(supported, resource).parse(
          fields(new URLSearchParams(z.string().parse(b.query))),
        );
        const registered = await registrationFor(q, params.client_id, resource);
        if (!registered || !registered.redirects.includes(params.redirect_uri))
          return bad(400, "invalid_client");
        const choices = await q(
          'SELECT s.id,s.name,m."displayName" AS resident FROM "Stay" s JOIN "StayMember" m ON m."stayId"=s.id WHERE m."accountId"=$1',
          [user.account],
        );
        if (b.action === "preview")
          return reply({
            choices,
            client: params.client_id,
            label: registered.label,
            refresh: registered.can_refresh,
            scopes: params.scope,
            redirect: params.redirect_uri,
          });
        const redirect = new URL(params.redirect_uri);
        redirect.searchParams.set("iss", origin);
        redirect.searchParams.set("state", params.state);
        if (b.action === "deny")
          redirect.searchParams.set("error", "access_denied");
        else {
          if (b.action !== "allow") return bad();
          const allowed = z
            .array(z.string())
            .min(1)
            .max(supported.length)
            .parse(b.scopes ?? params.scope);
          if (
            !allowed.every((s) => params.scope.includes(s)) ||
            new Set(allowed).size !== allowed.length
          )
            return bad(403);
          const selected = z.array(z.uuid()).parse(b.stays);
          if (!selected.length && !allowed.includes("onboarding:write"))
            return bad(403);
          if (!selected.every((id) => choices.some((c) => c.id === id)))
            return bad(403);
          const code = random();
          await q(
            "INSERT INTO mcp_grant(account,client,resource,scopes,stays,challenge,redirect,code,expires,refresh_until) VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '60 seconds',CASE WHEN $9 THEN now()+interval '30 days' END)",
            [
              user.account,
              params.client_id,
              resource,
              allowed,
              selected,
              params.code_challenge,
              params.redirect_uri,
              hash(code),
              b.refresh === true && registered.can_refresh,
            ],
          );
          redirect.searchParams.set("code", code);
        }
        return reply({ url: redirect.href });
      });
    } catch (e) {
      if (e instanceof BodyTooLargeError) return bad(413);
      if (e instanceof ToolError) return bad(403);
      if (e instanceof SyntaxError || e instanceof z.ZodError) return bad();
      return bad(503, "temporarily_unavailable");
    }
  };
}
