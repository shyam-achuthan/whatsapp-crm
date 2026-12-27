import postgres from "postgres";

const g = globalThis as unknown as { __sql?: postgres.Sql };

/** One pool per process. Connecting is lazy, so importing this during `next build` is safe. */
export const sql: postgres.Sql = (g.__sql ??= postgres(process.env.DATABASE_URL ?? "postgres://crm:crm@localhost:5433/crm", {
  max: Number(process.env.DB_POOL ?? 10),
  onnotice: () => {},
  // Compiling our many-part queries took up to 3.6 seconds; running them takes a fraction of one.
  // A page someone gave up on must not leave its question running for good.
  connection: { jit: "off" as unknown as boolean, ...(process.env.NEXT_RUNTIME ? { statement_timeout: 120_000 } : {}) },
}));

/** Accepts the pool or a transaction, so helpers can join a caller's transaction. */
export type Db = postgres.Sql | postgres.TransactionSql;
export type Json = postgres.JSONValue;

/** Keeps the answer to an expensive question for a minute, so busy dashboards don't ask it on every new message. */
const kept = new Map<string, { until: number; value: Promise<any> }>();
export function slowly<T extends readonly any[]>(key: string, ask: () => PromiseLike<T>): Promise<T> {
  const k = kept.get(key);
  if (k && k.until > Date.now()) return k.value;
  if (kept.size > 1000) kept.clear();
  const value = Promise.resolve(ask()).catch((e) => { kept.delete(key); throw e; });
  kept.set(key, { until: Date.now() + 60_000, value });
  return value;
}
