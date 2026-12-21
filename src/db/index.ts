import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type PulseDatabase = PostgresJsDatabase<typeof schema>;

let cachedClient: ReturnType<typeof postgres> | null = null;
let cachedDb: PulseDatabase | null = null;

export function hasDatabaseUrl(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

/**
 * Lazily initializes the Postgres/Drizzle instance so builds and unit tests
 * without DATABASE_URL do not throw at module import time.
 */
export function getDb(): PulseDatabase {
  if (cachedDb) {
    return cachedDb;
  }

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  cachedClient = postgres(connectionString, {
    prepare: false,
    max: 10,
  });
  cachedDb = drizzle(cachedClient, { schema });
  return cachedDb;
}

export const db: PulseDatabase = new Proxy({} as PulseDatabase, {
  get(_target, prop, receiver) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

export { schema };
