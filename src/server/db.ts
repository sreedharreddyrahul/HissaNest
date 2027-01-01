import pg from "pg";
export type Query = (
  sql: string,
  values?: unknown[],
) => Promise<Record<string, any>[]>;
export type Transaction = <T>(work: (q: Query) => Promise<T>) => Promise<T>;
export function postgres(url: string) {
  const u = new URL(url);
  if (!["postgres:", "postgresql:"].includes(u.protocol))
    throw Error("Expected PostgreSQL");
  const pool = new pg.Pool({
    host: u.hostname,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.slice(1)),
    port: Number(u.port || 5432),
    ssl: { rejectUnauthorized: true },
    max: 2,
    connectionTimeoutMillis: 7000,
    idleTimeoutMillis: 30000,
    allowExitOnIdle: true,
  });
  pool.on("error", () => console.error("Database connection closed"));
  const tx: Transaction = async (work) => {
    const c = await pool.connect();
    let discard = false;
    try {
      await c.query(
        "BEGIN; SET LOCAL search_path TO hissanest, pg_temp; SET LOCAL statement_timeout = '10s'",
      );
      const result = await work(
        async (sql, args) => (await c.query(sql, args)).rows,
      );
      await c.query("COMMIT");
      return result;
    } catch (e) {
      try {
        await c.query("ROLLBACK");
      } catch {
        discard = true;
      }
      throw e;
    } finally {
      c.release(discard);
    }
  };
  return { tx, pool };
}
