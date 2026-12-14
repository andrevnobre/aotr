/**
 * Ranking the links on a page (study note 07). Two policies:
 * - `first-visible`: visible content links in page order, then the other
 *   content links, then header/footer. No probabilities. Works from day one.
 * - `markov2`: the server's next-page distribution for (prev, cur),
 *   restricted to this page's candidates, renormalized and calibrated.
 * Pages already seen in the session are never candidates.
 */
import { applyCalibration } from "./calib";
import type { Snapshot } from "./links";

export type Policy = "markov2" | "first-visible";

export interface SiteConfig {
  v: 1;
  policy: Policy;
  /** Remote switch for speculation (the actuator), not for prediction. */
  enabled: boolean;
  budget: number;
  threshold: number;
  holdout: number;
  canon: Array<[string, string]>;
  /** Path prefixes never speculated on (still predicted and logged). */
  skip?: string[];
  calib: Array<[number, number]>;
  built: string | null;
}

export interface Candidate {
  path: string;
  key: string;
  /** Calibrated probability of being the next page; null for the no-model policy. */
  p: number | null;
}

/** Candidate paths, deduplicated by key, without seen pages. First path wins for a key. */
function candidates(paths: string[], seen: Set<string>, key: (p: string) => string, into: Map<string, string>) {
  for (const path of paths) {
    const k = key(path);
    if (!seen.has(k) && !into.has(k)) into.set(k, path);
  }
}

export function firstVisible(snap: Snapshot, seen: Set<string>, key: (p: string) => string): Candidate[] {
  const visible = new Set(snap.visible);
  const ordered = new Map<string, string>();
  candidates(snap.visible, seen, key, ordered);
  candidates(snap.links.filter((l) => !visible.has(l)), seen, key, ordered);
  candidates(snap.chrome, seen, key, ordered);
  return [...ordered].map(([k, path]) => ({ path, key: k, p: null }));
}

export function markov(
  snap: Snapshot,
  seen: Set<string>,
  key: (p: string) => string,
  probs: Array<[string, number]>,
  calib: Array<[number, number]>,
): Candidate[] {
  const byKey = new Map<string, string>();
  candidates([...snap.links, ...snap.chrome], seen, key, byKey);
  const kept = probs.filter(([k]) => byKey.has(k));
  const z = kept.reduce((a, [, p]) => a + p, 0);
  if (z <= 0) return [];
  return kept
    .map(([k, p]) => ({ path: byKey.get(k)!, key: k, p: applyCalibration(calib, p / z) }))
    .sort((a, b) => (b.p ?? 0) - (a.p ?? 0));
}
