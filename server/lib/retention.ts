import type { Db } from "./db.ts";

const TABLES = ["views", "links", "readies", "clicks", "preds", "specs"] as const;

export async function purgeOld(db: Db, days: number): Promise<Record<string, number>> {
  if (!Number.isFinite(days) || days < 30) throw new Error(`refusing retention of ${days} days`);
  const out: Record<string, number> = {};
  for (const t of TABLES) {
    const rows = await db.query<{ n: string | number }>(
      `with d as (delete from ${t} where received < now() - make_interval(days => $1) returning 1) select count(*) as n from d`,
      [days],
    );
    out[t] = Number(rows[0]?.n ?? 0);
  }
  return out;
}
