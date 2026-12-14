/**
 * Holdout measurement (study note 09): does speculation make pages appear
 * sooner? Intent-to-treat difference in median time-to-content between
 * groups, with a cluster bootstrap over sessions, a sample-ratio check,
 * and what speculation cost (waste) and achieved (hits).
 */
import { compileRules, pageKey, type CanonRule } from "../../client/src/keys.ts";

export interface NavRow {
  sid: string;
  grp: "treatment" | "control";
  path: string;
  /** Time to content of this page view; null if it never settled. */
  ms: number | null;
  capped: boolean | null;
  /** The spec decision on the page the shopper came from. */
  specPaths: string[] | null;
  acted: boolean | null;
  /** The prediction logged on the page the shopper came from. */
  predTop: string[] | null;
}

export interface SpecRow {
  grp: "treatment" | "control";
  paths: string[];
  acted: boolean;
  reason: string;
}

export interface Dist {
  n: number;
  median: number | null;
  p75: number | null;
}

export interface Report {
  sessions: { treatment: number; control: number; controlShare: number; expected: number; srmP: number };
  ready: {
    treatment: Dist;
    control: Dist;
    /** Treatment median minus control median (negative = faster with speculation). */
    diffMedian: number | null;
    ci95: [number, number] | null;
  };
  perHit: { hit: Dist; miss: Dist };
  prediction: { navigations: number; top1: number; top3: number };
  speculation: {
    pageViews: number;
    acted: number;
    prefetched: number;
    hits: number;
    /** Hits per prefetched path. */
    precision: number | null;
    /** Prefetched paths never visited, per page view acted on. */
    wastePerView: number | null;
    reasons: Record<string, number>;
  };
}

export function quantile(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

const dist = (xs: number[]): Dist => ({ n: xs.length, median: quantile(xs, 0.5), p75: quantile(xs, 0.75) });

/** Deterministic PRNG so a report is reproducible. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 95% interval of median(treatment) − median(control), resampling whole sessions. */
export function clusterBootstrap(
  treatment: number[][],
  control: number[][],
  iterations = 1000,
  seed = 1,
): [number, number] | null {
  if (treatment.length < 2 || control.length < 2) return null;
  const rand = mulberry32(seed);
  const draw = (clusters: number[][]) => {
    const out: number[] = [];
    for (let i = 0; i < clusters.length; i++) out.push(...clusters[Math.floor(rand() * clusters.length)]);
    return out;
  };
  const diffs: number[] = [];
  for (let b = 0; b < iterations; b++) {
    const t = quantile(draw(treatment), 0.5);
    const c = quantile(draw(control), 0.5);
    if (t != null && c != null) diffs.push(t - c);
  }
  if (diffs.length < iterations / 2) return null;
  return [quantile(diffs, 0.025)!, quantile(diffs, 0.975)!];
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 erf). */
function phi(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/** Two-sided p-value that the control share differs from `expected` (normal approximation to the binomial). */
export function srmP(control: number, total: number, expected: number): number {
  if (total === 0 || expected <= 0 || expected >= 1) return 1;
  const z = (control - total * expected) / Math.sqrt(total * expected * (1 - expected));
  return 2 * (1 - phi(Math.abs(z)));
}

export function measure(
  navs: NavRow[],
  specs: SpecRow[],
  sessions: { treatment: number; control: number },
  opts: { canon: CanonRule[]; holdout: number; iterations?: number },
): Report {
  const rules = compileRules(opts.canon);
  const key = (p: string) => pageKey(p, rules);

  const settled = navs.filter((n) => n.ms != null && n.capped === false);
  const bySession = (grp: NavRow["grp"]) => {
    const m = new Map<string, number[]>();
    for (const n of settled) if (n.grp === grp) (m.get(n.sid) ?? m.set(n.sid, []).get(n.sid)!).push(n.ms!);
    return [...m.values()];
  };
  const t = bySession("treatment");
  const c = bySession("control");
  const tAll = t.flat();
  const cAll = c.flat();
  const tm = quantile(tAll, 0.5);
  const cm = quantile(cAll, 0.5);

  const isHit = (n: NavRow) => !!n.acted && !!n.specPaths?.some((p) => key(p) === key(n.path));
  const hitMs = settled.filter((n) => n.grp === "treatment" && isHit(n)).map((n) => n.ms!);
  const missMs = settled.filter((n) => n.grp === "treatment" && !isHit(n)).map((n) => n.ms!);

  const withPred = navs.filter((n) => n.predTop && n.predTop.length);
  const inTop = (n: NavRow, k: number) => n.predTop!.slice(0, k).some((p) => key(p) === key(n.path));

  const acted = specs.filter((s) => s.acted);
  const prefetched = acted.reduce((a, s) => a + s.paths.length, 0);
  const hits = navs.filter(isHit).length;
  const reasons: Record<string, number> = {};
  for (const s of specs) reasons[s.reason] = (reasons[s.reason] ?? 0) + 1;

  const total = sessions.treatment + sessions.control;
  return {
    sessions: {
      ...sessions,
      controlShare: total ? sessions.control / total : 0,
      expected: opts.holdout,
      srmP: srmP(sessions.control, total, opts.holdout),
    },
    ready: {
      treatment: dist(tAll),
      control: dist(cAll),
      diffMedian: tm != null && cm != null ? tm - cm : null,
      ci95: clusterBootstrap(t, c, opts.iterations ?? 1000),
    },
    perHit: { hit: dist(hitMs), miss: dist(missMs) },
    prediction: {
      navigations: withPred.length,
      top1: withPred.length ? withPred.filter((n) => inTop(n, 1)).length / withPred.length : 0,
      top3: withPred.length ? withPred.filter((n) => inTop(n, 3)).length / withPred.length : 0,
    },
    speculation: {
      pageViews: specs.length,
      acted: acted.length,
      prefetched,
      hits,
      precision: prefetched ? hits / prefetched : null,
      wastePerView: acted.length ? (prefetched - hits) / acted.length : null,
      reasons,
    },
  };
}
