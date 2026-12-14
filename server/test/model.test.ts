import { describe, expect, it } from "vitest";
import { build, type ViewRow } from "../lib/build.ts";
import { applyCalibration, distribution, ece, isotonic, restrict, train } from "../lib/model.ts";

describe("Markov2 with backoff", () => {
  const c = train([
    { prev: null, cur: "/", next: "/a" },
    { prev: null, cur: "/", next: "/a" },
    { prev: null, cur: "/", next: "/b" },
    { prev: "/x", cur: "/", next: "/b" },
    { prev: "/x", cur: "/", next: "/b" },
    { prev: null, cur: "/a", next: "/c" },
  ]);

  it("is a proper distribution over seen keys", () => {
    const d = distribution(c, null, "/", 10, 10);
    const total = d.reduce((s, [, p]) => s + p, 0);
    expect(total).toBeCloseTo(1, 6);
  });

  it("matches the backoff formula", () => {
    // pop: /a 2/6, /b 3/6, /c 1/6. Row1(/): a 2, b 3 (n1 = 5). Row2(/x,/): b 2.
    const p1b = (3 + 10 * (3 / 6)) / (5 + 10);
    const p2b = (2 + 10 * p1b) / (2 + 10);
    const d = Object.fromEntries(distribution(c, "/x", "/", 10, 10));
    expect(d["/b"]).toBeCloseTo(p2b, 10);
    expect(d["/b"]).toBeGreaterThan(d["/a"]);
  });

  it("restricts to candidates and renormalizes, or gives nothing", () => {
    const d = distribution(c, null, "/", 10, 10);
    const r = restrict(d, new Set(["/a", "/c", "/unseen"]));
    expect(r.map(([k]) => k)).toEqual(["/a", "/c"]);
    expect(r.reduce((s, [, p]) => s + p, 0)).toBeCloseTo(1, 10);
    expect(restrict(d, new Set(["/unseen"]))).toEqual([]);
  });
});

describe("isotonic calibration", () => {
  it("is monotone and matches observed rates", () => {
    const pts: Array<[number, number]> = [
      [0.1, 0], [0.1, 0], [0.2, 1], [0.2, 0], [0.3, 0], [0.5, 1], [0.6, 1], [0.9, 1],
    ];
    const cal = isotonic(pts);
    for (let i = 1; i < cal.length; i++) expect(cal[i][1]).toBeGreaterThanOrEqual(cal[i - 1][1]);
    expect(applyCalibration(cal, 0.05)).toBe(0);
    // Ties are pooled whatever their order.
    expect(isotonic([[0.5, 1], [0.5, 0], [0.5, 1], [0.5, 0]])).toEqual([[0.5, 0.5]]);
    expect(applyCalibration(cal, 0.95)).toBe(1);
    expect(applyCalibration([], 0.42)).toBe(0.42);
  });

  it("ECE is zero for perfect probabilities", () => {
    expect(ece([[0.5, 1], [0.5, 0], [1, 1]])).toBeCloseTo(0, 10);
  });
});

describe("build", () => {
  const DAY = 86_400_000;
  const now = 100 * DAY;
  /** Sessions list →->links→product, with the product slug varying, half of them recent. */
  function rows(n: number): ViewRow[] {
    const out: ViewRow[] = [];
    for (let i = 0; i < n; i++) {
      const received = now - (i % 2 ? 3 : 30) * DAY;
      const sid = `s${i}`;
      const list = { pid: `${sid}-1`, sid, path: "/list", prev: null, kind: "load", ts: received, received,
        links: ["/produto/1/caneca", "/produto/2/garrafa"], chrome: ["/"] };
      const target = Math.floor(i / 2) % 4 === 0 ? "/produto/2/garrafa-azul" : "/produto/1/caneca-v2";
      const prod = { pid: `${sid}-2`, sid, path: target, prev: list.pid, kind: "route", ts: received + 1, received,
        links: ["/list"], chrome: ["/"] };
      const back = { pid: `${sid}-3`, sid, path: "/list", prev: prod.pid, kind: "back", ts: received + 2, received,
        links: null, chrome: null };
      out.push(list, prod, back);
    }
    return out;
  }
  const canon: Array<[string, string]> = [["^(/produto/[^/]+)/.*$", "$1"]];

  it("keys pages by rule, skips back navigations, and calibrates on the recent window", () => {
    const { model, stats } = build(rows(800), { canon, beta1: 10, beta2: 10, now, minCases: 300 });
    expect(Object.keys(model.counts.m1["/list"])).toEqual(expect.arrayContaining(["/produto/1", "/produto/2"]));
    expect(model.counts.m1["/produto/1"]).toBeUndefined(); // only a back navigation leaves it
    expect(stats.transitions).toBe(800);
    expect(stats.cases).toBe(400);
    expect(stats.offList).toBe(0);
    expect(stats.calibrated).toBe(true);
    expect(stats.hit1).toBeCloseTo(0.75, 2);
    // Calibrated top choice ≈ its real frequency.
    expect(applyCalibration(model.calib, 0.75)).toBeCloseTo(0.75, 1);
    expect(stats.ece).toBeLessThan(0.01);
  });

  it("stays uncalibrated below the minimum number of cases", () => {
    const { model, stats } = build(rows(100), { canon, beta1: 10, beta2: 10, now, minCases: 300 });
    expect(stats.calibrated).toBe(false);
    expect(model.calib).toEqual([]);
  });
});
