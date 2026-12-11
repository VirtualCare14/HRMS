import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { Pool } from "pg";
import * as schema from "./schema.ts";

declare global {
  var _postgresPool: Pool | undefined;
  var _pgliteClient: PGlite | undefined;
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
    const dataDir = path.resolve(process.cwd(), ".pglite-data");
    global._pgliteClient = new PGlite(dataDir);
  }
  return global._pgliteClient;
};

export const db: NodePgDatabase<typeof schema> = hasPgEnv
  ? drizzle(createPool(), { schema })
  : (drizzlePglite(createPgliteClient(), { schema }) as unknown as NodePgDatabase<typeof schema>);
