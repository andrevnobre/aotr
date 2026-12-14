import { neon } from "@neondatabase/serverless";

/** The only thing the app needs from a database. Neon over HTTP in production, PGlite in tests. */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

let cached: Db | null = null;

export function db(): Db {
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = neon(url);
  cached = { query: async (text, params = []) => (await sql.query(text, params)) as never };
  return cached;
}
