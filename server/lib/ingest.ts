import type { Db } from "./db.ts";
import { parseBatch } from "./validate.ts";

export interface Site {
  key: string;
  origins: string[];
  holdout: number;
  active: boolean;
}

/** Sites change rarely; a short cache saves a round trip on most batches. */
const SITE_TTL_MS = 60_000;
const siteCache = new Map<string, { site: Site | null; at: number }>();

export async function getSite(db: Db, key: string, now = Date.now()): Promise<Site | null> {
  const hit = siteCache.get(key);
  if (hit && now - hit.at < SITE_TTL_MS) return hit.site;
  const rows = await db.query<Site>("select key, origins, holdout, active from sites where key = $1", [key]);
  const site = rows[0] ?? null;
  siteCache.set(key, { site, at: now });
  return site;
}

export function clearSiteCache(): void {
  siteCache.clear();
}

export type IngestResult =
  | { status: 204; inserted: number; dropped: number; origin: string }
  | { status: 400 | 403; error: string };

/**
 * One statement for the whole batch (one HTTP round trip to the database).
 * Every insert ignores duplicates: a batch delivered twice changes nothing.
 */
const INSERT = `
with e as (select x from jsonb_array_elements($4::jsonb) as x),
v as (
  insert into views (pid, site, sid, grp, sv, path, prev, kind, ts)
  select x->>'pid', $1, $2, $3, $5, x->>'path', x->>'prev', x->>'kind', to_timestamp((x->>'ts')::float8 / 1000)
  from e where x->>'t' = 'view'
  on conflict do nothing returning 1
),
l as (
  insert into links (pid, site, links, visible, chrome, total, ts)
  select x->>'pid', $1,
    array(select jsonb_array_elements_text(x->'links')),
    array(select jsonb_array_elements_text(x->'visible')),
    array(select jsonb_array_elements_text(x->'chrome')),
    (x->>'total')::int, to_timestamp((x->>'ts')::float8 / 1000)
  from e where x->>'t' = 'links'
  on conflict do nothing returning 1
),
r as (
  insert into readies (pid, site, ms, capped, ts)
  select x->>'pid', $1, (x->>'ms')::int, (x->>'capped')::boolean, to_timestamp((x->>'ts')::float8 / 1000)
  from e where x->>'t' = 'ready'
  on conflict do nothing returning 1
),
c as (
  insert into clicks (pid, site, to_path, idx, chrome, visible, new_tab, ts)
  select x->>'pid', $1, x->>'to', (x->>'idx')::int, (x->>'chrome')::boolean, (x->>'visible')::boolean,
    (x->>'newTab')::boolean, to_timestamp((x->>'ts')::float8 / 1000)
  from e where x->>'t' = 'click'
  on conflict do nothing returning 1
),
p as (
  insert into preds (pid, site, policy, top, probs, ts)
  select x->>'pid', $1, x->>'policy',
    array(select jsonb_array_elements_text(x->'top')),
    array(select (jsonb_array_elements_text(x->'probs'))::real),
    to_timestamp((x->>'ts')::float8 / 1000)
  from e where x->>'t' = 'pred'
  on conflict do nothing returning 1
),
s as (
  insert into specs (pid, site, mode, paths, acted, reason, ts)
  select x->>'pid', $1, x->>'mode', array(select jsonb_array_elements_text(x->'paths')),
    (x->>'acted')::boolean, x->>'reason', to_timestamp((x->>'ts')::float8 / 1000)
  from e where x->>'t' = 'spec'
  on conflict do nothing returning 1
)
select (select count(*) from v) + (select count(*) from l) + (select count(*) from r) + (select count(*) from c) + (select count(*) from p) + (select count(*) from s) as inserted`;

export async function ingest(db: Db, body: string, origin: string | undefined): Promise<IngestResult> {
  const parsed = parseBatch(body);
  if (!parsed.ok) return { status: 400, error: parsed.error };
  const { batch } = parsed;
  const site = await getSite(db, batch.site);
  if (!site || !site.active) return { status: 403, error: "unknown site" };
  if (!origin || !site.origins.includes(origin)) return { status: 403, error: "origin not allowed" };
  if (!batch.events.length) return { status: 204, inserted: 0, dropped: batch.dropped, origin };
  const rows = await db.query<{ inserted: string | number }>(INSERT, [
    batch.site,
    batch.sid,
    batch.grp,
    JSON.stringify(batch.events),
    batch.sv,
  ]);
  return { status: 204, inserted: Number(rows[0]?.inserted ?? 0), dropped: batch.dropped, origin };
}
