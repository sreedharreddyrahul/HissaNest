import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { extname } from "node:path";
import { friends, groups, categories, type Entry } from "./model.ts";
const host = "127.0.0.1:4387";
const entries: Entry[] = [
  ["Dinner at Toscano", 0, 2, 0, 2400, 0],
  ["Uber to airport", 1, 0, 1, -840, 1],
  ["Weekly groceries", 2, 1, 2, 1680, 2],
  ["Movie tickets", 3, 2, 3, -1200, 3],
  ["Electricity bill", 4, 1, 4, 2400, 4],
  ["Beach resort", 0, 0, 4, 3800, 5],
  ["Lunch", 1, 2, 0, -900, 6],
  ["Furniture", 2, 1, 4, 1920, 7],
].map(([title, friend, group, category, amount, days]) => ({
  title: String(title),
  friend: +friend,
  group: +group,
  category: +category,
  total: Math.abs(+amount) * 100,
  delta: +amount * 50,
  date: new Date(Date.now() - Number(days) * 86400000).toISOString(),
}));
const files = new Set(readdirSync("public"));
const mime: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
};
createServer(async (req, res) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  const fail = (status: number) => {
    res.writeHead(status).end();
  };
  if (req.headers.host !== host) return fail(403);
  try {
    const path = req.url!.slice(1) || "index.html";
    if (path !== "api") {
      if (req.method !== "GET" || !files.has(path) || !mime[extname(path)])
        return fail(404);
      res.setHeader("Content-Type", mime[extname(path)]);
      return res.end(readFileSync("public/" + path));
    }
    if (req.method === "POST") {
      if (
        req.headers.origin !== "http://" + host ||
        req.headers["content-type"] !== "application/json"
      )
        return fail(403);
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return fail(413);
      }
      const { friend, group, category, total, title, paid, version, settle } =
        JSON.parse(body);
      if (!Number.isInteger(friend) || !friends[friend]) return fail(400);
      if (version !== entries.length) return fail(409);
      if (entries.length >= 500) return fail(429);
      const date = new Date().toISOString();
      if (settle === true) {
        const delta = -entries.reduce(
          (n, e) => (e.friend === friend ? n + e.delta : n),
          0,
        );
        if (!delta) return fail(400);
        entries.unshift({
          friend,
          date,
          delta,
          total: Math.abs(delta),
          category: 5,
          group: 3,
          title: "Settlement",
        });
      } else {
        if (
          !Number.isInteger(group) ||
          !groups[group] ||
          !Number.isInteger(category) ||
          !categories[category] ||
          category === 5 ||
          typeof title !== "string" ||
          !title.trim() ||
          title.length > 60 ||
          typeof paid !== "boolean" ||
          !Number.isInteger(total) ||
          total < 2 ||
          total > 100000000
        )
          return fail(400);
        entries.unshift({
          friend,
          date,
          title: title.trim(),
          group,
          category,
          total,
          delta: Math.floor(total / 2) * (paid ? 1 : -1),
        });
      }
    } else if (req.method !== "GET") return fail(405);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(entries));
  } catch {
    fail(400);
  }
}).listen(4387, "127.0.0.1", () => console.log("http://" + host));
