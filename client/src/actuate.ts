/**
 * The actuator (study note 08): turns a ranking into speculative loads.
 * aotr decides which paths and when; loading is done by
 * - the app's prefetch handler (single-page apps: route code + data), or
 * - Speculation Rules (multi-page sites), when the app registered no handler.
 * Every decision is logged as a `spec` event, including the ones not acted on.
 */
import type { Group, SpecEvent } from "./events";
import type { Candidate, SiteConfig } from "./predict";

/** Loads a path's code and data ahead of the click. Must only issue reads. */
export type PrefetchHandler = (path: string) => unknown;

declare global {
  interface Window {
    /** Set by the app (script-tag installs): the prefetch handler. */
    aotrPrefetch?: PrefetchHandler;
  }
}

export type SpecReason = SpecEvent["reason"];

export interface ActContext {
  pid: string;
  group: Group;
  config: SiteConfig;
  policy: string;
}

/** Paths to speculate on: above the threshold when there are probabilities, otherwise the first `budget`. */
export function choose(ranked: Candidate[], config: SiteConfig): string[] {
  const budget = Math.max(0, Math.min(10, Math.floor(config.budget)));
  const withP = ranked.length > 0 && ranked.every((c) => c.p != null);
  const skip = config.skip ?? [];
  const allowed = ranked.filter((c) => !skip.some((p) => c.path === p || c.path.startsWith(p.endsWith("/") ? p : p + "/")));
  const eligible = withP ? allowed.filter((c) => (c.p as number) >= config.threshold) : allowed;
  return eligible.slice(0, budget).map((c) => c.path);
}

function saveData(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!c && (c.saveData === true || c.effectiveType === "slow-2g" || c.effectiveType === "2g");
}

function rulesSupported(): boolean {
  return typeof HTMLScriptElement !== "undefined" && HTMLScriptElement.supports?.("speculationrules") === true;
}

const RULES_ID = "aotr-speculation-rules";

function writeRules(paths: string[]) {
  document.getElementById(RULES_ID)?.remove();
  if (!paths.length) return;
  const s = document.createElement("script");
  s.type = "speculationrules";
  s.id = RULES_ID;
  s.textContent = JSON.stringify({ prefetch: [{ source: "list", urls: paths, eagerness: "immediate" }] });
  document.head.appendChild(s);
}

export interface ActuatorOptions {
  emit: (e: SpecEvent) => void;
  /** Explicit handler; otherwise `window.aotrPrefetch`, otherwise Speculation Rules if supported. */
  handler?: PrefetchHandler;
}

export function createActuator(opts: ActuatorOptions) {
  const done = new Set<string>();
  return function act(ranked: Candidate[], ctx: ActContext): void {
    const chosen = choose(ranked, ctx.config).filter((p) => !done.has(p));
    const handler = opts.handler ?? window.aotrPrefetch;
    const mode: SpecEvent["mode"] = handler ? "handler" : rulesSupported() ? "rules" : "none";
    let reason: SpecReason = "ok";
    if (ctx.group === "control") reason = "control";
    else if (!ctx.config.enabled) reason = "off";
    else if (saveData()) reason = "save-data";
    else if (mode === "none") reason = "no-handler";
    else if (!chosen.length) reason = "none-eligible";

    if (reason === "ok") {
      if (mode === "handler") {
        for (const p of chosen) {
          done.add(p);
          try {
            void Promise.resolve(handler!(p)).catch(() => undefined);
          } catch {
            // a failing handler must never break the page
          }
        }
      } else {
        chosen.forEach((p) => done.add(p));
        writeRules(chosen);
      }
    } else if (mode === "rules") {
      writeRules([]);
    }
    opts.emit({ t: "spec", pid: ctx.pid, ts: Date.now(), mode, paths: chosen, acted: reason === "ok", reason });
  };
}
