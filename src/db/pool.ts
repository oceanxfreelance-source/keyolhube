// Database connection. Local development and tests use node-postgres; Neon (production) uses the
// Neon serverless driver over WebSockets. Both connect as the restricted procure_app role.
import { neonConfig, Pool as NeonPool } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import ws from "ws";
import * as schema from "./schema";

export type Schema = typeof schema;
// Both drivers return node-postgres style results ({ rows }), so one type covers them.
export type Db = NodePgDatabase<Schema>;

const g = globalThis as unknown as { __procureDb?: Db; __procureUrl?: string };

export function getDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (g.__procureDb && g.__procureUrl === url) return g.__procureDb;
  let db: Db;
  if (/\.neon\.tech|neon\.build/.test(url)) {
    neonConfig.webSocketConstructor = ws;
    db = drizzleNeon(new NeonPool({ connectionString: url, max: 5 }), { schema }) as unknown as Db;
  } else {
    db = drizzlePg(new pg.Pool({ connectionString: url, max: 10 }), { schema }) as unknown as Db;
  }
  g.__procureDb = db;
  g.__procureUrl = url;
  return db;
}
