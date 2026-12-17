import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../lib/db.ts";
import { clearSiteCache, ingest } from "../lib/ingest.ts";
import { purgeOld } from "../lib/retention.ts";
import { parseBatch } from "../lib/validate.ts";

const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const ORIGIN = "https://shop.test";
const T = 1_765_737_600_000;

async function freshDb(): Promise<Db & { pg: PGlite }> {
  const pg = new PGlite();
  await pg.exec(schema);
  await pg.query("insert into sites (key, name, origins) values ('s1', 'Shop', $1)", [[ORIGIN]]);
  return { pg, query: async (text, params) => (await pg.query(text, params)).rows as never };
}

function batch(events: unknown[], extra: Record<string, unknown> = {}) {
  return JSON.stringify({ v: 1, site: "s1", sid: "sess-1", grp: "treatment", sent: T, events, ...extra });
}

const view = { t: "view", pid: "pv-1", ts: T, path: "/list", prev: null, kind: "load" };
const links = { t: "links", pid: "pv-1", ts: T + 1000, links: ["/p/a", "/p/b"], visible: ["/p/a"], chrome: ["/"], total: 4 };
const ready = { t: "ready", pid: "pv-1", ts: T + 1000, ms: 320, capped: false };
const click = { t: "click", pid: "pv-1", ts: T + 5000, to: "/p/b", idx: 1, chrome: false, visible: false, newTab: false };
const view2 = { t: "view", pid: "pv-2", ts: T + 5100, path: "/p/b", prev: "pv-1", kind: "route" };

describe("parseBatch", () => {
  it("rejects a bad envelope and drops single bad events", () => {
    expect(parseBatch("nope")).toEqual({ ok: false, error: "not json" });
    expect(parseBatch(batch([view], { v: 2 }))).toMatchObject({ ok: false });
    expect(parseBatch(batch([view], { grp: "x" }))).toMatchObject({ ok: false });
    expect(parseBatch(batch([]))).toMatchObject({ ok: false });
    const r = parseBatch(
      batch([
        view,
        { ...view, pid: "" },
        { ...view, path: "https://evil.test/" },
        { ...links, links: Array(151).fill("/x") },
        { ...ready, ms: -1 },
        { ...click, ts: 12 },
        { t: "other", pid: "x", ts: T },
      ]),
    );
    expect(r.ok && r.batch.events.length).toBe(1);
    expect(r.ok && r.batch.dropped).toBe(6);
  });
});

describe("ingest", () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  beforeEach(async () => {
    clearSiteCache();
    db = await freshDb();
  });

  it("stores every event type in its table", async () => {
    const r = await ingest(db, batch([view, links, ready, click, view2]), ORIGIN);
    expect(r).toMatchObject({ status: 204, inserted: 5, dropped: 0 });
    const views = await db.query("select pid, sid, grp, path, prev, kind from views order by ts");
    expect(views).toEqual([
      { pid: "pv-1", sid: "sess-1", grp: "treatment", path: "/list", prev: null, kind: "load" },
      { pid: "pv-2", sid: "sess-1", grp: "treatment", path: "/p/b", prev: "pv-1", kind: "route" },
    ]);
    expect(await db.query("select links, visible, chrome, total from links")).toEqual([
      { links: ["/p/a", "/p/b"], visible: ["/p/a"], chrome: ["/"], total: 4 },
    ]);
    expect(await db.query("select ms, capped from readies")).toEqual([{ ms: 320, capped: false }]);
    expect(await db.query("select to_path, idx, new_tab from clicks")).toEqual([{ to_path: "/p/b", idx: 1, new_tab: false }]);
    const [{ ts }] = await db.query<{ ts: Date }>("select ts from views where pid = 'pv-1'");
    expect(ts.getTime()).toBe(T);
  });

  it("stores the script build with each view, null when the script does not send it", async () => {
    await ingest(db, batch([view], { sv: "202612171030" }), ORIGIN);
    await ingest(db, batch([view2]), ORIGIN);
    expect(await db.query("select pid, sv from views order by ts")).toEqual([
      { pid: "pv-1", sv: "202612171030" },
      { pid: "pv-2", sv: null },
    ]);
  });

  it("stores predictions, with or without probabilities", async () => {
    const pred = { t: "pred", pid: "pv-1", ts: T, policy: "markov2", top: ["/p/b", "/p/a"], probs: [0.4, 0.1] };
    const pred2 = { t: "pred", pid: "pv-2", ts: T, policy: "first-visible", top: ["/p/a"], probs: [] };
    expect(await ingest(db, batch([pred, pred2, { ...pred, pid: "pv-3", probs: [2] }]), ORIGIN)).toMatchObject({
      inserted: 2,
      dropped: 1,
    });
    const rows = await db.query<{ policy: string; top: string[]; probs: number[] }>("select policy, top, probs from preds order by pid");
    expect(rows[0]).toMatchObject({ policy: "markov2", top: ["/p/b", "/p/a"] });
    expect(rows[0].probs[0]).toBeCloseTo(0.4, 5);
    expect(rows[1]).toMatchObject({ policy: "first-visible", probs: [] });
  });

  it("stores speculation decisions", async () => {
    const spec = { t: "spec", pid: "pv-1", ts: T, mode: "handler", paths: ["/p/a"], acted: true, reason: "ok" };
    const bad = { ...spec, pid: "pv-2", reason: "whatever" };
    expect(await ingest(db, batch([spec, bad]), ORIGIN)).toMatchObject({ inserted: 1, dropped: 1 });
    expect(await db.query("select mode, paths, acted, reason from specs")).toEqual([
      { mode: "handler", paths: ["/p/a"], acted: true, reason: "ok" },
    ]);
  });

  it("ignores a batch delivered twice", async () => {
    await ingest(db, batch([view, links, ready, click]), ORIGIN);
    const again = await ingest(db, batch([view, links, ready, click]), ORIGIN);
    expect(again).toMatchObject({ status: 204, inserted: 0 });
  });

  it("refuses unknown sites, inactive sites and origins not on the allowlist", async () => {
    expect(await ingest(db, batch([view], { site: "nope" }), ORIGIN)).toMatchObject({ status: 403 });
    expect(await ingest(db, batch([view]), "https://other.test")).toMatchObject({ status: 403 });
    expect(await ingest(db, batch([view]), undefined)).toMatchObject({ status: 403 });
    await db.query("update sites set active = false");
    clearSiteCache();
    expect(await ingest(db, batch([view]), ORIGIN)).toMatchObject({ status: 403 });
    expect(await db.query("select * from views")).toEqual([]);
  });

  it("answers 400 to garbage without touching the database", async () => {
    expect(await ingest(db, "{", ORIGIN)).toMatchObject({ status: 400 });
  });
});

describe("retention", () => {
  it("deletes only rows received before the cutoff, and refuses short windows", async () => {
    const db = await freshDb();
    clearSiteCache();
    await ingest(db, batch([view, view2, ready]), ORIGIN);
    await db.query("update views set received = now() - interval '200 days' where pid = 'pv-1'");
    expect(await purgeOld(db, 180)).toEqual({ views: 1, links: 0, readies: 0, clicks: 0, preds: 0, specs: 0 });
    expect(await db.query("select pid from views")).toEqual([{ pid: "pv-2" }]);
    await expect(purgeOld(db, 7)).rejects.toThrow();
  });
});
