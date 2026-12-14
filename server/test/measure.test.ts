import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { clearSiteCache, ingest } from "../lib/ingest.ts";
import { clusterBootstrap, measure, quantile, srmP, type NavRow } from "../lib/measure.ts";
import { loadNavigations, loadSpecs, sessionCounts } from "../lib/store.ts";

describe("statistics", () => {
  it("quantiles interpolate", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([], 0.5)).toBeNull();
  });

  it("flags a sample ratio mismatch and not a normal split", () => {
    expect(srmP(100, 1000, 0.1)).toBeGreaterThan(0.5);
    expect(srmP(60, 1000, 0.1)).toBeLessThan(0.001);
  });

  it("bootstrap interval covers a real difference and is reproducible", () => {
    const t = Array.from({ length: 60 }, (_, i) => [300 + (i % 7) * 10, 320 + (i % 5) * 10]);
    const c = Array.from({ length: 40 }, (_, i) => [600 + (i % 7) * 10, 620 + (i % 5) * 10]);
    const ci = clusterBootstrap(t, c, 500)!;
    expect(ci[0]).toBeLessThan(-250);
    expect(ci[1]).toBeLessThan(-200);
    expect(clusterBootstrap(t, c, 500)).toEqual(ci);
    expect(clusterBootstrap([[1]], c)).toBeNull();
  });
});

describe("measure", () => {
  const nav = (over: Partial<NavRow>): NavRow => ({
    sid: "s", grp: "treatment", path: "/p/1/x", ms: 300, capped: false, specPaths: null, acted: null, predTop: null, ...over,
  });

  it("compares groups, separates hits, and counts waste", () => {
    const navs = [
      nav({ sid: "a", ms: 100, specPaths: ["/p/1/old-slug", "/p/2"], acted: true, predTop: ["/p/1/old-slug"] }),
      nav({ sid: "a", ms: 500, path: "/p/3", specPaths: ["/p/2"], acted: true, predTop: ["/p/2", "/p/9", "/p/3"] }),
      nav({ sid: "b", ms: 900, capped: true }), // never settled properly: excluded from timing
      nav({ sid: "c", grp: "control", ms: 600, specPaths: ["/p/1"], acted: false, predTop: ["/p/1"] }),
    ];
    const specs = [
      { grp: "treatment" as const, paths: ["/p/1/old-slug", "/p/2"], acted: true, reason: "ok" },
      { grp: "treatment" as const, paths: ["/p/2"], acted: true, reason: "ok" },
      { grp: "control" as const, paths: ["/p/1"], acted: false, reason: "control" },
    ];
    const r = measure(navs, specs, { treatment: 9, control: 1 }, { canon: [["^(/p/[^/]+)/.*$", "$1"]], holdout: 0.1, iterations: 50 });
    expect(r.ready.treatment).toMatchObject({ n: 2, median: 300 });
    expect(r.ready.control).toMatchObject({ n: 1, median: 600 });
    expect(r.ready.diffMedian).toBe(-300);
    expect(r.perHit.hit).toMatchObject({ n: 1, median: 100 });
    expect(r.perHit.miss).toMatchObject({ n: 1, median: 500 });
    expect(r.speculation).toMatchObject({ pageViews: 3, acted: 2, prefetched: 3, hits: 1, reasons: { ok: 2, control: 1 } });
    expect(r.speculation.precision).toBeCloseTo(1 / 3);
    expect(r.speculation.wastePerView).toBe(1);
    expect(r.prediction).toMatchObject({ navigations: 3, top1: 2 / 3, top3: 1 });
    expect(r.sessions).toMatchObject({ controlShare: 0.1 });
  });
});

describe("report queries", () => {
  it("joins each navigation to the decision on the page it came from", async () => {
    const pg = new PGlite();
    await pg.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
    await pg.query("insert into sites (key, name, origins) values ('s1', 'Shop', $1)", [["https://shop.test"]]);
    const db = { query: async (t: string, p?: unknown[]) => (await pg.query(t, p)).rows as never };
    clearSiteCache();
    const T = Date.now();
    const body = (grp: string, sid: string, events: unknown[]) => JSON.stringify({ v: 1, site: "s1", sid, grp, sent: T, events });
    await ingest(db, body("treatment", "s-t", [
      { t: "view", pid: "a1", ts: T, path: "/list", prev: null, kind: "load" },
      { t: "pred", pid: "a1", ts: T, policy: "first-visible", top: ["/p/1"], probs: [] },
      { t: "spec", pid: "a1", ts: T, mode: "handler", paths: ["/p/1"], acted: true, reason: "ok" },
      { t: "view", pid: "a2", ts: T + 1, path: "/p/1", prev: "a1", kind: "route" },
      { t: "ready", pid: "a2", ts: T + 2, ms: 120, capped: false },
    ]), "https://shop.test");
    await ingest(db, body("control", "s-c", [
      { t: "view", pid: "b1", ts: T, path: "/list", prev: null, kind: "load" },
      { t: "spec", pid: "b1", ts: T, mode: "handler", paths: ["/p/1"], acted: false, reason: "control" },
      { t: "view", pid: "b2", ts: T + 1, path: "/p/1", prev: "b1", kind: "route" },
      { t: "ready", pid: "b2", ts: T + 2, ms: 480, capped: false },
    ]), "https://shop.test");
    const w = { from: new Date(T - 86_400_000), to: new Date(T + 86_400_000) };
    const navs = await loadNavigations(db, "s1", w);
    expect(navs).toHaveLength(2);
    expect(navs.find((n) => n.grp === "treatment")).toMatchObject({ path: "/p/1", ms: 120, specPaths: ["/p/1"], acted: true, predTop: ["/p/1"] });
    const r = measure(navs, await loadSpecs(db, "s1", w), await sessionCounts(db, "s1", w), { canon: [], holdout: 0.1, iterations: 20 });
    expect(r.ready.diffMedian).toBe(-360);
    expect(r.speculation.hits).toBe(1);
  });
});
