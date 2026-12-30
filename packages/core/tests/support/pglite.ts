import { PGlite } from "@electric-sql/pglite";
import { createPoolDatabase, type PostgresPool } from "@loom-sdk/app/node";

/**
 * A real Postgres engine (PGlite: Postgres compiled to WASM, in process, no
 * service to install) behind the same `createPoolDatabase` wrapper production
 * puts over a `pg` pool. This is the approach loom's own Postgres tests use.
 *
 * PGlite is one session, so there is no real pooling: a transaction here is
 * pinned by construction and tests must not interleave requests. What it does
 * not cover: network, TLS, Neon's pooler, and `pg`'s driver.
 */
export async function openPglite(dataDir?: string) {
  const pglite = new PGlite(dataDir);
  await pglite.waitReady;
  const run = async (text: string, params?: unknown[]) => {
    // No parameters: the simple protocol, which allows the multi-statement DDL loom runs.
    if (params === undefined) {
      const results = await pglite.exec(text);
      return { rows: results.at(-1)?.rows ?? [] };
    }
    return { rows: (await pglite.query(text, params)).rows };
  };
  const pool: PostgresPool = {
    query: run as PostgresPool["query"],
    connect: async () => ({ query: run as PostgresPool["query"], release: () => {} }),
  };
  return { pglite, db: createPoolDatabase(pool), close: () => pglite.close() };
}
