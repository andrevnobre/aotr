import type { CanonRule } from "../../client/src/keys.ts";
import type { Model, ModelStats, ViewRow } from "./build.ts";
import type { Db } from "./db.ts";

export interface SiteSettings {
  key: string;
  active: boolean;
  holdout: number;
  canon: CanonRule[];
  policy: string;
  enabled: boolean;
  budget: number;
  threshold: number;
  beta1: number;
  beta2: number;
  skip: string[];
}

export async function siteSettings(db: Db, key: string): Promise<SiteSettings | null> {
  const rows = await db.query<SiteSettings>(
    `select key, active, holdout, canon, policy, enabled, budget, threshold, beta1, beta2, skip from sites where key = $1`,
    [key],
  );
  return rows[0] ?? null;
}

export async function activeSites(db: Db): Promise<SiteSettings[]> {
  return db.query<SiteSettings>(
    `select key, active, holdout, canon, policy, enabled, budget, threshold, beta1, beta2, skip from sites where active`,
  );
}

export async function loadViews(db: Db, site: string, days = 180): Promise<ViewRow[]> {
  const rows = await db.query<Omit<ViewRow, "ts" | "received"> & { ts: number | string; received: number | string }>(
    `select v.pid, v.sid, v.path, v.prev, v.kind,
            extract(epoch from v.ts) * 1000 as ts, extract(epoch from v.received) * 1000 as received,
            l.links, l.chrome
       from views v left join links l on l.pid = v.pid
      where v.site = $1 and v.received > now() - make_interval(days => $2)`,
    [site, days],
  );
  return rows.map((r) => ({ ...r, ts: Number(r.ts), received: Number(r.received) }));
}

export async function saveModel(db: Db, site: string, model: Model, stats: ModelStats): Promise<void> {
  await db.query(`insert into models (site, body, stats) values ($1, $2::jsonb, $3::jsonb)`, [
    site,
    JSON.stringify(model),
    JSON.stringify(stats),
  ]);
  // Keep the last 7 builds per site.
  await db.query(
    `delete from models where site = $1 and id not in (select id from models where site = $1 order by built desc limit 7)`,
    [site],
  );
}

export interface StoredModel {
  built: string;
  body: Model;
  stats: ModelStats;
}

const MODEL_TTL_MS = 10 * 60_000;
const modelCache = new Map<string, { m: StoredModel | null; at: number }>();

export async function latestModel(db: Db, site: string, now = Date.now()): Promise<StoredModel | null> {
  const hit = modelCache.get(site);
  if (hit && now - hit.at < MODEL_TTL_MS) return hit.m;
  const rows = await db.query<{ built: Date | string; body: Model; stats: ModelStats }>(
    `select built, body, stats from models where site = $1 order by built desc limit 1`,
    [site],
  );
  const r = rows[0];
  const m = r ? { built: new Date(r.built).toISOString(), body: r.body, stats: r.stats } : null;
  modelCache.set(site, { m, at: now });
  return m;
}

export function clearModelCache(): void {
  modelCache.clear();
}

/** The policy the browser should use: the model only once it is calibrated on enough cases. */
export function effectivePolicy(s: SiteSettings, m: StoredModel | null): "markov2" | "first-visible" {
  return s.policy === "markov2" && m?.stats.calibrated ? "markov2" : "first-visible";
}

export interface TimeWindow {
  from: Date;
  to: Date;
}

/** Route navigations in the window, with what was predicted and speculated on the page they came from. */
export async function loadNavigations(db: Db, site: string, w: TimeWindow) {
  return db.query<{
    sid: string;
    grp: "treatment" | "control";
    path: string;
    ms: number | null;
    capped: boolean | null;
    specPaths: string[] | null;
    acted: boolean | null;
    predTop: string[] | null;
  }>(
    `select w.sid, w.grp, w.path, r.ms, r.capped, s.paths as "specPaths", s.acted, pr.top as "predTop"
       from views w
       join views p on p.pid = w.prev and p.site = w.site
       left join readies r on r.pid = w.pid
       left join specs s on s.pid = p.pid
       left join preds pr on pr.pid = p.pid
      where w.site = $1 and w.kind = 'route' and w.received >= $2 and w.received < $3`,
    [site, w.from.toISOString(), w.to.toISOString()],
  );
}

export async function loadSpecs(db: Db, site: string, w: TimeWindow) {
  return db.query<{ grp: "treatment" | "control"; paths: string[]; acted: boolean; reason: string }>(
    `select v.grp, s.paths, s.acted, s.reason
       from specs s join views v on v.pid = s.pid
      where s.site = $1 and s.received >= $2 and s.received < $3`,
    [site, w.from.toISOString(), w.to.toISOString()],
  );
}

export async function sessionCounts(db: Db, site: string, w: TimeWindow) {
  const rows = await db.query<{ grp: string; n: string | number }>(
    `select grp, count(distinct sid) as n from views where site = $1 and received >= $2 and received < $3 group by grp`,
    [site, w.from.toISOString(), w.to.toISOString()],
  );
  const get = (g: string) => Number(rows.find((r) => r.grp === g)?.n ?? 0);
  return { treatment: get("treatment"), control: get("control") };
}

/** Daily volume, for the dashboard. */
export async function dailyVolume(db: Db, site: string, w: TimeWindow) {
  const rows = await db.query<{ day: string; views: string | number; sessions: string | number }>(
    `select to_char(date_trunc('day', received), 'YYYY-MM-DD') as day, count(*) as views, count(distinct sid) as sessions
       from views where site = $1 and received >= $2 and received < $3 group by 1 order by 1`,
    [site, w.from.toISOString(), w.to.toISOString()],
  );
  return rows.map((r) => ({ day: r.day, views: Number(r.views), sessions: Number(r.sessions) }));
}
