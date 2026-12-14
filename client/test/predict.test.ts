import { describe, expect, it } from "vitest";
import { firstVisible, markov } from "../src/predict";
import { compileRules, pageKey } from "../src/keys";

const rules = compileRules([["^(/p/[^/]+)/.*$", "$1"], ["(", "broken rule is skipped"]]);
const key = (p: string) => pageKey(p, rules);
const snap = { links: ["/p/1/a", "/p/2/b", "/p/1/a-other-slug", "/p/3/c"], visible: ["/p/2/b"], chrome: ["/", "/p/3/c"], total: 9 };

describe("page keys", () => {
  it("applies the first matching rule and leaves other paths alone", () => {
    expect(key("/p/123/slug")).toBe("/p/123");
    expect(key("/list")).toBe("/list");
  });
});

describe("firstVisible", () => {
  it("ranks visible, then other content, then header/footer, one entry per key, without seen pages", () => {
    const r = firstVisible(snap, new Set(["/p/3"]), key);
    expect(r.map((c) => c.path)).toEqual(["/p/2/b", "/p/1/a", "/"]);
    expect(r.every((c) => c.p === null)).toBe(true);
  });
});

describe("markov", () => {
  it("restricts, renormalizes and sorts", () => {
    const r = markov(snap, new Set(), key, [["/p/9", 0.5], ["/p/1", 0.2], ["/p/3", 0.3]], []);
    expect(r.map((c) => [c.path, c.p])).toEqual([["/p/3/c", 0.6], ["/p/1/a", 0.4]]);
  });

  it("returns nothing when no candidate has mass", () => {
    expect(markov(snap, new Set(), key, [["/p/9", 1]], [])).toEqual([]);
  });
});
