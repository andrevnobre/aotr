import { afterEach, describe, expect, it, vi } from "vitest";
import { choose, createActuator } from "../src/actuate";
import type { SpecEvent } from "../src/events";
import type { Candidate, SiteConfig } from "../src/predict";

const cfg = (over: Partial<SiteConfig> = {}): SiteConfig => ({
  v: 1, policy: "markov2", enabled: true, budget: 2, threshold: 0.1, holdout: 0.1, canon: [], calib: [], built: null, ...over,
});
const withP: Candidate[] = [
  { path: "/a", key: "/a", p: 0.5 },
  { path: "/b", key: "/b", p: 0.12 },
  { path: "/c", key: "/c", p: 0.11 },
  { path: "/d", key: "/d", p: 0.05 },
];
const noP: Candidate[] = withP.map((c) => ({ ...c, p: null }));

describe("choose", () => {
  it("keeps candidates above the threshold, up to the budget", () => {
    expect(choose(withP, cfg())).toEqual(["/a", "/b"]);
    expect(choose(withP, cfg({ threshold: 0.3 }))).toEqual(["/a"]);
    expect(choose(withP, cfg({ budget: 0 }))).toEqual([]);
  });
  it("never chooses skipped paths", () => {
    expect(choose(noP, cfg({ skip: ["/a", "/c"] }))).toEqual(["/b", "/d"]);
    expect(choose([{ path: "/a/1", key: "/a/1", p: null }, ...noP], cfg({ skip: ["/a"] }))).toEqual(["/b", "/c"]);
  });

  it("takes the first `budget` when there are no probabilities", () => {
    expect(choose(noP, cfg({ budget: 3 }))).toEqual(["/a", "/b", "/c"]);
  });
});

describe("actuator", () => {
  afterEach(() => {
    delete window.aotrPrefetch;
    vi.unstubAllGlobals();
    document.head.innerHTML = "";
  });
  const run = (ctxOver = {}, handler?: (p: string) => unknown, ranked = withP) => {
    const events: SpecEvent[] = [];
    const act = createActuator({ emit: (e) => events.push(e), handler });
    act(ranked, { pid: "pv", group: "treatment", config: cfg(), policy: "markov2", ...ctxOver });
    return { events, act };
  };

  it("calls the app's handler for each chosen path, once per path", () => {
    const calls: string[] = [];
    const events: SpecEvent[] = [];
    const act = createActuator({ emit: (e) => events.push(e), handler: (p) => calls.push(p) });
    const ctx = { pid: "pv", group: "treatment" as const, config: cfg(), policy: "markov2" };
    act(withP, ctx);
    act(withP, { ...ctx, pid: "pv2" });
    expect(calls).toEqual(["/a", "/b"]);
    expect(events[0]).toMatchObject({ mode: "handler", paths: ["/a", "/b"], acted: true, reason: "ok" });
    expect(events[1]).toMatchObject({ paths: [], acted: false, reason: "none-eligible" });
  });

  it("uses window.aotrPrefetch when no handler is passed", () => {
    const calls: string[] = [];
    window.aotrPrefetch = (p) => calls.push(p);
    run();
    expect(calls).toEqual(["/a", "/b"]);
  });

  it("never acts for the control group or when switched off, but logs the decision", () => {
    const calls: string[] = [];
    const h = (p: string) => calls.push(p);
    expect(run({ group: "control" }, h).events[0]).toMatchObject({ paths: ["/a", "/b"], acted: false, reason: "control" });
    expect(run({ config: cfg({ enabled: false }) }, h).events[0]).toMatchObject({ acted: false, reason: "off" });
    expect(calls).toEqual([]);
  });

  it("respects Save-Data", () => {
    vi.stubGlobal("navigator", { ...navigator, connection: { saveData: true } });
    const calls: string[] = [];
    expect(run({}, (p) => calls.push(p)).events[0]).toMatchObject({ acted: false, reason: "save-data" });
    expect(calls).toEqual([]);
  });

  it("writes Speculation Rules when there is no handler and the browser supports them", () => {
    const supports = vi.fn((t: string) => t === "speculationrules");
    (HTMLScriptElement as unknown as { supports: unknown }).supports = supports;
    const { events } = run();
    const s = document.getElementById("aotr-speculation-rules") as HTMLScriptElement;
    expect(s.type).toBe("speculationrules");
    expect(JSON.parse(s.textContent!)).toEqual({ prefetch: [{ source: "list", urls: ["/a", "/b"], eagerness: "immediate" }] });
    expect(events[0]).toMatchObject({ mode: "rules", acted: true });
    delete (HTMLScriptElement as unknown as { supports?: unknown }).supports;
  });

  it("logs no-handler when nothing can load ahead", () => {
    expect(run().events[0]).toMatchObject({ mode: "none", acted: false, reason: "no-handler" });
  });

  it("survives a throwing handler", () => {
    expect(() => run({}, () => { throw new Error("boom"); })).not.toThrow();
  });
});
