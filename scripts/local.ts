/// <reference types="emscripten" />
import { googleConfig } from "../src/server/google.ts";
import { mkdirSync, chmodSync } from "node:fs";

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { service } from "../src/server/service.ts";
import config from "../vercel.json" with { type: "json" };
import { postgres, type Transaction } from "../src/server/db.ts";
const hosted = process.argv.includes("--prisma");
const port = hosted ? 4391 : 4390;
const origin = "http://localhost:" + port;
async function database(): Promise<Transaction> {
  if (hosted) {
    const url = process.env.PRISMA_CONNECTION_STRING;
    if (!url) throw Error("Missing Prisma connection string");
    const { tx } = postgres(url);
    try {
      await tx((q) => q('SELECT 1 FROM "Stay" LIMIT 0'));
    } catch {
      throw Error("Could not access the hosted HissaNest schema");
    }
    return tx;
  }
  mkdirSync("./.local-db", { recursive: true, mode: 0o700 });
  chmodSync("./.local-db", 0o700);
  const db = new PGlite("./.local-db");
  if (
    !(await db.query("select 1 from pg_namespace where nspname='hissanest'"))
      .rows.length
  )
    await db.transaction(async (t) => {
      await t.exec(
        readFileSync("prisma/migrations/001_hissanest/migration.sql", "utf8"),
      );
    });
  if (
    !(
      await db.query(
        "select 1 from information_schema.tables where table_schema='hissanest' and table_name='Merchant'",
      )
    ).rows.length
  )
    await db.transaction((t) =>
      t.exec(
        readFileSync("prisma/migrations/003_merchants/migration.sql", "utf8"),
      ),
    );
  for (const folder of [
    "004_expense_kinds",
    "005_service_catalogue",
    "006_other_merchant",
    "007_settlements",
    "008_profile_photos",
    "009_entertainment_kinds",
    "010_entertainment_merchants",
    "012_nest_roles",
    "013_history",
    "015_budgets",
    "016_emergency_contacts",
    "017_nest_staff",
    "018_staff_merchant",
    "019_nest_alerts",
    "020_bill_kinds",
    "021_bills",
    "022_electricity_providers",
    "023_settlement_view",
    "024_rolling_settlements",
  ]) {
    await db.exec(
      readFileSync("prisma/migrations/" + folder + "/migration.sql", "utf8"),
    );
  }
  await db.exec("SET search_path TO hissanest");
  return (work) =>
    db.transaction((t) =>
      work(async (s, v) => (await t.query<Record<string, any>>(s, v)).rows),
    );
}
const run = service(await database(), origin, googleConfig());
createServer(async (req, res) => {
  try {
    if (req.headers.host !== "localhost:" + port)
      return res.writeHead(403).end();
    for (const { key, value } of config.headers[0].headers)
      res.setHeader(key, value);
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/api/stay" && req.method === "POST") {
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 32768) return res.writeHead(413).end();
      }
      const result = await run(
        new Request(origin + req.url, {
          method: "POST",
          body,
          headers: req.headers as Record<string, string>,
        }),
      );
      res.setHeader("set-cookie", result.headers.getSetCookie());
      res.setHeader("content-type", "application/json");
      return res.writeHead(result.status).end(await result.text());
    }
    const file = req.url === "/" ? "index.html" : req.url?.slice(1) || "";
    if (
      !/^(index\.html|expense-hills\.svg|merchants\/[a-z0-9-]+\.jpg|icon\.svg|google\.svg|hissanest\.png|app\.(js|css)|[\w-]+\.woff2)$/.test(
        file,
      )
    )
      return res.writeHead(404).end();
    res.setHeader(
      "Content-Type",
      file.endsWith("jpg")
        ? "image/jpeg"
        : file.endsWith("png")
          ? "image/png"
          : file.endsWith("svg")
            ? "image/svg+xml"
            : file.endsWith("html")
              ? "text/html"
              : file.endsWith("js")
                ? "text/javascript"
                : file.endsWith("css")
                  ? "text/css"
                  : "font/woff2",
    );
    res.end(readFileSync("public/" + file));
  } catch {
    res.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => console.log(origin));
