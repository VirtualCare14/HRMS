import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";
import * as schema from "./schema.ts";

declare global {
  var _postgresPool: Pool | undefined;
  var _pgliteClient: PGlite | undefined;
  var _dbInitPromise: Promise<void> | undefined;
}

const hasPgEnv = Boolean(
  process.env.SQL_HOST &&
    process.env.SQL_DB_NAME &&
    process.env.SQL_USER &&
    process.env.SQL_PASSWORD
);

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on("error", (err) => {
      console.error("Unexpected error on idle SQL pool client:", err);
    });
  }
  return global._postgresPool;
};

const createPgliteClient = () => {
  if (!global._pgliteClient) {
    if (process.env.PGLITE_DATA_DIR === ":memory:") {
      global._pgliteClient = new PGlite();
    } else {
      const dataDir = process.env.PGLITE_DATA_DIR
        ? path.resolve(process.cwd(), process.env.PGLITE_DATA_DIR)
        : path.resolve(process.cwd(), ".pglite-data");
      global._pgliteClient = new PGlite(dataDir);
    }
  }
  return global._pgliteClient;
};

const pgliteDb = hasPgEnv
  ? null
  : drizzlePglite(createPgliteClient(), { schema });

export const db: NodePgDatabase<typeof schema> = hasPgEnv
  ? drizzle(createPool(), { schema })
  : (pgliteDb as unknown as NodePgDatabase<typeof schema>);

export async function ensureDatabaseInitialized(): Promise<void> {
  if (hasPgEnv || !pgliteDb) {
    return;
  }
  if (!global._dbInitPromise) {
    const migrationsFolder = path.resolve(process.cwd(), "drizzle");
    global._dbInitPromise = migratePglite(pgliteDb, { migrationsFolder }).catch(
      (err) => {
        global._dbInitPromise = undefined;
        throw err;
      }
    );
  }
  return global._dbInitPromise;
}

export async function checkDatabaseHealth(): Promise<{ ok: boolean; engine: "postgres" | "pglite"; latencyMs: number }> {
  const start = performance.now();
  try {
    if (hasPgEnv) {
      await createPool().query("SELECT 1");
      return { ok: true, engine: "postgres", latencyMs: Number((performance.now() - start).toFixed(2)) };
    }
    await createPgliteClient().query("SELECT 1");
    return { ok: true, engine: "pglite", latencyMs: Number((performance.now() - start).toFixed(2)) };
  } catch {
    return {
      ok: false,
      engine: hasPgEnv ? "postgres" : "pglite",
      latencyMs: Number((performance.now() - start).toFixed(2)),
    };
  }
}
