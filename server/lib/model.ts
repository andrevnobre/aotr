/**
 * Markov2 with backoff to Markov1 and popularity (study notes 02 and 07),
 * over page keys, with daily isotonic calibration on a time split.
 *
 *   P1(y | cur)       = (n(cur→y) + β1·Ppop(y)) / (n(cur) + β1)
 *   P2(y | prev, cur) = (n(prev,cur→y) + β2·P1(y | cur)) / (n(prev,cur) + β2)
 */

import { applyCalibration } from "../../client/src/calib.ts";

export { applyCalibration };

export type Row = Record<string, number>;

export interface Counts {
  m1: Record<string, Row>;
  /** Keyed by `${prev}\u0001${cur}`. */
  m2: Record<string, Row>;
  pop: Row;
  total: number;
}

export interface Transition {
  /** Key of the page before `cur`, or null at the start of a path. */
  prev: string | null;
  cur: string;
  next: string;
}

const SEP = "\u0001";
/** Popularity candidates offered beyond the conditional rows. */
const POP_TOP = 100;
/** Entries returned by `distribution`. */
export const DIST_LIMIT = 200;

function bump(row: Row, k: string) {
  row[k] = (row[k] ?? 0) + 1;
}

export function train(transitions: Iterable<Transition>): Counts {
  const c: Counts = { m1: {}, m2: {}, pop: {}, total: 0 };
  for (const t of transitions) {
    bump((c.m1[t.cur] ??= {}), t.next);
    if (t.prev != null) bump((c.m2[t.prev + SEP + t.cur] ??= {}), t.next);
    bump(c.pop, t.next);
    c.total += 1;
  }
  return c;
}

const sum = (row: Row) => Object.values(row).reduce((a, b) => a + b, 0);

/** Most popular keys, computed once per model. */
export function popTop(c: Counts, n = POP_TOP): Array<[string, number]> {
  return Object.entries(c.pop)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, n)
    .map(([k, v]) => [k, v / c.total]);
}

/**
 * Backoff probabilities for the next page after (prev, cur), over the keys
 * in either conditional row plus the most popular keys. Sorted, highest first.
 */
export function distribution(
  c: Counts,
  prev: string | null,
  cur: string,
  beta1: number,
  beta2: number,
  top: Array<[string, number]> = popTop(c),
  limit = DIST_LIMIT,
): Array<[string, number]> {
  if (c.total === 0) return [];
  const ppop = (y: string) => (c.pop[y] ?? 0) / c.total;
  const row1 = c.m1[cur] ?? {};
  const row2 = prev != null ? (c.m2[prev + SEP + cur] ?? {}) : {};
  const n1 = sum(row1);
  const n2 = sum(row2);
  const keys = new Set<string>([...Object.keys(row2), ...Object.keys(row1), ...top.map(([k]) => k)]);
  const out: Array<[string, number]> = [];
  for (const y of keys) {
    const p1 = ((row1[y] ?? 0) + beta1 * ppop(y)) / (n1 + beta1);
    const p2 = ((row2[y] ?? 0) + beta2 * p1) / (n2 + beta2);
    if (p2 > 0) out.push([y, p2]);
  }
  out.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return out.slice(0, limit);
}

/** Restrict to candidate keys and renormalize (note 07, section 3). Empty if no candidate has mass. */
export function restrict(dist: Array<[string, number]>, candidates: Set<string>): Array<[string, number]> {
  const kept = dist.filter(([k]) => candidates.has(k));
  const z = kept.reduce((a, [, p]) => a + p, 0);
  return z > 0 ? kept.map(([k, p]) => [k, p / z]) : [];
}

// ---------------------------------------------------------------- calibration

/** Isotonic regression by pool-adjacent-violators. Returns breakpoints [score, probability], increasing. */
export function isotonic(points: Array<[score: number, hit: number]>): Array<[number, number]> {
  // Equal scores are one point (their mean outcome): otherwise the order of ties makes fake steps.
  const groups = new Map<number, { sum: number; n: number }>();
  for (const [x, y] of points) {
    const g = groups.get(x) ?? groups.set(x, { sum: 0, n: 0 }).get(x)!;
    g.sum += y;
    g.n += 1;
  }
  const sorted = [...groups.entries()].sort((a, b) => a[0] - b[0]);
  const blocks: Array<{ lo: number; hi: number; sum: number; n: number }> = [];
  for (const [x, g] of sorted) {
    blocks.push({ lo: x, hi: x, sum: g.sum, n: g.n });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1];
      const a = blocks[blocks.length - 2];
      if (a.sum / a.n <= b.sum / b.n) break;
      blocks.splice(blocks.length - 2, 2, { lo: a.lo, hi: b.hi, sum: a.sum + b.sum, n: a.n + b.n });
    }
  }
  const out: Array<[number, number]> = [];
  for (const b of blocks) {
    const v = b.sum / b.n;
    out.push([b.lo, v]);
    if (b.hi !== b.lo) out.push([b.hi, v]);
  }
  return out;
}

/** Expected calibration error over fixed bins (same bins as Phase 0). */
export function ece(points: Array<[prob: number, hit: number]>): number {
  const edges = [0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9, 1.0001];
  let err = 0;
  for (let i = 0; i < edges.length - 1; i++) {
    const inBin = points.filter(([p]) => p >= edges[i] && p < edges[i + 1]);
    if (!inBin.length) continue;
    const meanP = inBin.reduce((a, [p]) => a + p, 0) / inBin.length;
    const rate = inBin.reduce((a, [, h]) => a + h, 0) / inBin.length;
    err += (inBin.length / points.length) * Math.abs(meanP - rate);
  }
  return err;
}
