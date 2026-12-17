/**
 * Wire format, version 1. Every event carries the page-view id (`pid`) it
 * belongs to; `ts` is epoch milliseconds. See docs/collector.md.
 */

export type Group = "treatment" | "control";

/** How the page view started. */
export type ViewKind = "load" | "route" | "back";

export interface ViewEvent {
  t: "view";
  pid: string;
  ts: number;
  path: string;
  /** Page view the shopper came from (same tab or a new tab opened from it). */
  prev: string | null;
  kind: ViewKind;
}

export interface LinksEvent {
  t: "links";
  pid: string;
  ts: number;
  /** Internal links in the content, in DOM order, deduplicated. */
  links: string[];
  /** Subset of `links` inside the viewport at snapshot time. */
  visible: string[];
  /** Links inside header/footer/nav: they repeat on every page. */
  chrome: string[];
  /** Matching elements before deduplication and caps. */
  total: number;
}

export interface ClickEvent {
  t: "click";
  pid: string;
  ts: number;
  to: string;
  /** Position in the latest `links` snapshot, or -1 (chrome or not captured). */
  idx: number;
  chrome: boolean;
  visible: boolean;
  newTab: boolean;
}

export interface ReadyEvent {
  t: "ready";
  pid: string;
  ts: number;
  /**
   * Milliseconds from the start of the navigation (the click, or the start
   * of the document for a first load) to the last DOM change before the
   * page settled.
   */
  ms: number;
  /** True when the page settled only because the cap was reached. */
  capped: boolean;
}

export interface PredEvent {
  t: "pred";
  pid: string;
  ts: number;
  /** Policy used: `markov2`, `first-visible`, or `fallback` (markov2 had nothing for this page). */
  policy: string;
  /** Top candidates (paths), best first, at most 5. */
  top: string[];
  /** Their calibrated probabilities; empty when the policy has none. */
  probs: number[];
}

export interface SpecEvent {
  t: "spec";
  pid: string;
  ts: number;
  /** How it would load: the app's handler, Speculation Rules, or nothing available. */
  mode: "handler" | "rules" | "none";
  /** Paths chosen (logged even when not acted on). */
  paths: string[];
  acted: boolean;
  reason: "ok" | "control" | "off" | "save-data" | "no-handler" | "none-eligible";
}

export type CollectorEvent = ViewEvent | LinksEvent | ClickEvent | ReadyEvent | PredEvent | SpecEvent;

export interface Batch {
  v: 1;
  site: string;
  sid: string;
  grp: Group;
  /** Script build, set at build time. */
  sv?: string;
  sent: number;
  events: CollectorEvent[];
}
