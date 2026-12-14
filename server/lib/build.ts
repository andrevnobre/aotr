/**
 * Daily model build for one site (study note 07, section 5): transitions
 * from stored views, calibration fitted on the last `calibDays` with a model
 * trained only on earlier data, and the serving model trained on everything.
 */
import { compileRules, pageKey, type CanonRule } from "../../client/src/keys.ts";
import {
  applyCalibration,
  distribution,
  ece,
  isotonic,
  popTop,
  restrict,
  train,
  type Counts,
  type Transition,
} from "./model.ts";

export interface ViewRow {
  pid: string;
  sid: string;
  path: string;
  prev: string | null;
  kind: string;
  /** Shopper clock, ms. */
  ts: number;
  /** Server clock, ms. */
  received: number;
  links: string[] | null;
  chrome: string[] | null;
}

export interface BuildOptions {
  canon: CanonRule[];
  beta1: number;
  beta2: number;
  now: number;
  calibDays?: number;
  /** Below this many cases the model ships uncalibrated, and the site stays on the no-model policy. */
  minCases?: number;
}

export interface ModelStats {
  views: number;
  transitions: number;
  /** Evaluation cases in the calibration window (new-page navigations from a page with a link snapshot). */
  cases: number;
  calibrated: boolean;
  /** Share of cases whose target was not among the page's candidates. */
  offList: number;
  hit1: number;
  hit3: number;
  /** In-sample after calibration: a sanity check, not a test. */
  ece: number;
}

export interface Model {
  counts: Counts;
  top: Array<[string, number]>;
  calib: Array<[number, number]>;
  beta1: number;
  beta2: number;
}

interface Edge extends Transition {
  from: string;
  received: number;
}

export function build(rows: ViewRow[], opts: BuildOptions): { model: Model; stats: ModelStats } {
  const { beta1, beta2, now } = opts;
  const calibDays = opts.calibDays ?? 14;
  const minCases = opts.minCases ?? 300;
  const rules = compileRules(opts.canon);
  const key = (p: string) => pageKey(p, rules);

  const byPid = new Map(rows.map((r) => [r.pid, r]));
  const keyOf = new Map(rows.map((r) => [r.pid, key(r.path)]));

  // Pages seen in the session up to and including each view.
  const seenAt = new Map<string, Set<string>>();
  const bySession = new Map<string, ViewRow[]>();
  for (const r of rows) (bySession.get(r.sid) ?? bySession.set(r.sid, []).get(r.sid)!).push(r);
  for (const views of bySession.values()) {
    views.sort((a, b) => a.ts - b.ts);
    const seen = new Set<string>();
    for (const v of views) {
      seen.add(keyOf.get(v.pid)!);
      seenAt.set(v.pid, new Set(seen));
    }
  }

  // Real edges: a view and the view it came from. Back/forward is not a choice among links.
  const edges: Edge[] = [];
  for (const w of rows) {
    if (w.kind === "back" || !w.prev) continue;
    const p = byPid.get(w.prev);
    if (!p) continue;
    const cur = keyOf.get(p.pid)!;
    const next = keyOf.get(w.pid)!;
    if (cur === next) continue;
    const pp = p.prev ? byPid.get(p.prev) : undefined;
    edges.push({ prev: pp ? keyOf.get(pp.pid)! : null, cur, next, from: p.pid, received: w.received });
  }

  // Calibration: train before the window, score the window.
  const cutoff = now - calibDays * 86_400_000;
  const early = train(edges.filter((e) => e.received < cutoff));
  const earlyTop = popTop(early);
  const points: Array<[number, number]> = [];
  let cases = 0;
  let off = 0;
  let hit1 = 0;
  let hit3 = 0;
  for (const e of edges) {
    if (e.received < cutoff) continue;
    const src = byPid.get(e.from)!;
    if (!src.links) continue;
    const seen = seenAt.get(src.pid) ?? new Set<string>();
    if (seen.has(e.next)) continue; // revisit: not eligible
    cases += 1;
    const cands = new Set([...src.links, ...(src.chrome ?? [])].map(key).filter((k) => !seen.has(k)));
    if (!cands.has(e.next)) off += 1;
    const ranked = restrict(distribution(early, e.prev, e.cur, beta1, beta2, earlyTop), cands).slice(0, 5);
    ranked.forEach(([k, p], i) => {
      const hit = k === e.next ? 1 : 0;
      points.push([p, hit]);
      if (hit && i === 0) hit1 += 1;
      if (hit && i < 3) hit3 += 1;
    });
  }
  const calibrated = cases >= minCases && points.length > 0;
  const calib = calibrated ? isotonic(points) : [];

  const counts = train(edges);
  return {
    model: { counts, top: popTop(counts), calib, beta1, beta2 },
    stats: {
      views: rows.length,
      transitions: edges.length,
      cases,
      calibrated,
      offList: cases ? off / cases : 0,
      hit1: cases ? hit1 / cases : 0,
      hit3: cases ? hit3 / cases : 0,
      ece: calibrated ? ece(points.map(([p, h]) => [applyCalibration(calib, p), h])) : 0,
    },
  };
}
