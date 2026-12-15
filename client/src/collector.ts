import type { CollectorEvent, Group, ViewKind } from "./events";
import { createActuator, type PrefetchHandler } from "./actuate";
import { compileRules, pageKey } from "./keys";
import { LINK_SELECTOR, inViewport, isChrome, snapshot, targetOf, toPath, type PathOptions, type Snapshot } from "./links";
import { firstVisible, markov, type Candidate, type SiteConfig } from "./predict";
import {
  defaultStore,
  leaveHandoff,
  pathOf,
  randomId,
  rememberView,
  takeHandoff,
  touchSession,
  type KeyValueStore,
} from "./session";
import { Queue, browserSender, type Sender } from "./transport";

export interface CollectorOptions {
  /** Site key, issued per store. */
  site: string;
  /** Ingestion URL. */
  endpoint: string;
  /** Share of sessions in the control group (no speculation). Default 0.1. */
  holdout?: number;
  /** Detect route changes by wrapping the History API. Default true. Turn off and call `view()` from the router instead. */
  autoTrack?: boolean;
  keepQuery?: string[];
  exclude?: string[];
  /** The page has settled after this long without DOM changes. Default 1000 ms. */
  quietMs?: number;
  /** ...or after this long at most. Default 8000 ms. */
  maxMs?: number;
  /** Flush the queue this often. Default 5000 ms. */
  flushMs?: number;
  /** Rank the links of each page and log the prediction. Default true. */
  predict?: boolean;
  /** Defaults: the endpoint with `/collect` replaced by `/config` and `/next`. */
  configUrl?: string;
  nextUrl?: string;
  /** Speculate on the predictions (subject to the site's remote switch and the holdout). Default true. */
  speculate?: boolean;
  /** Loads a path ahead of the click (single-page apps). Default: `window.aotrPrefetch`, else Speculation Rules. */
  prefetch?: PrefetchHandler;
  /** Called with the ranked candidates of each settled page. */
  onPredict?: (ranked: Candidate[], ctx: PredictContext) => void;
  /** For tests. */
  fetchJson?: (url: string) => Promise<unknown>;
  store?: KeyValueStore;
  send?: Sender;
  random?: () => number;
}

export interface PredictContext {
  pid: string;
  group: Group;
  config: SiteConfig;
  policy: string;
}

export interface Collector {
  readonly sessionId: string;
  readonly group: Group;
  /** Current page view id (null on an excluded page). */
  readonly pageviewId: string | null;
  /** Record a page view for the current URL. Called automatically unless `autoTrack` is false. */
  view(kind?: ViewKind): void;
  flush(): void;
  stop(): void;
}

interface PendingNav {
  from: string;
  to: string;
  /** performance.now() at the click. */
  at: number;
}

/** A click must turn into a page view within this window to count as its cause. */
const CLICK_WINDOW_MS = 5000;

export function createCollector(options: CollectorOptions): Collector {
  const opts = {
    holdout: 0.1,
    autoTrack: true,
    keepQuery: [],
    exclude: [],
    quietMs: 1000,
    maxMs: 8000,
    flushMs: 5000,
    predict: true,
    speculate: true,
    // An option passed as undefined (e.g. a missing data- attribute) keeps its default.
    ...(Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)) as CollectorOptions),
  };
  const base = opts.endpoint.replace(/\/collect\/?$/, "");
  const configUrl = opts.configUrl ?? `${base}/config`;
  const nextUrl = opts.nextUrl ?? `${base}/next`;
  const fetchJson =
    opts.fetchJson ??
    ((url: string) => fetch(url, { credentials: "omit" }).then((r) => (r.ok ? r.json() : Promise.reject(r.status))));
  const pathOpts: PathOptions = { keepQuery: opts.keepQuery, exclude: opts.exclude };
  const store = opts.store ?? defaultStore();
  const random = opts.random ?? Math.random;
  const session = () => touchSession(store, Date.now(), opts.holdout, random);
  let current = session();
  const queue = new Queue({ endpoint: opts.endpoint, site: opts.site, session: () => current, send: opts.send ?? browserSender });

  let pid: string | null = null;
  let path: string | null = null;
  let lastLinks: string[] = [];
  let pending: PendingNav | null = null;
  let stopWatch: (() => void) | null = null;
  const cleanups: Array<() => void> = [];

  const emit = (e: CollectorEvent) => queue.push(e);

  const act = opts.speculate ? createActuator({ emit: (e) => queue.push(e), handler: opts.prefetch }) : null;

  // Site config, fetched once per page load (HTTP-cached for a minute).
  let keyFn: ((p: string) => string) | null = null;
  const config: Promise<SiteConfig | null> = opts.predict
    ? fetchJson(`${configUrl}?site=${encodeURIComponent(opts.site)}`)
        .then((c) => {
          const cfg = c as SiteConfig;
          const rules = compileRules(Array.isArray(cfg.canon) ? cfg.canon : []);
          keyFn = (p: string) => pageKey(p, rules);
          return cfg;
        })
        .catch(() => null)
    : Promise.resolve(null);

  async function predict(viewPid: string, viewPath: string, prevPath: string | null, snap: Snapshot) {
    const cfg = await config;
    if (!cfg || !keyFn || pid !== viewPid) return;
    const key = keyFn;
    const seen = new Set(current.pages.map(key));
    let policy: string = cfg.policy;
    let ranked: Candidate[] = [];
    if (cfg.policy === "markov2") {
      try {
        const q = `site=${encodeURIComponent(opts.site)}&cur=${encodeURIComponent(key(viewPath))}`;
        const prevQ = prevPath ? `&prev=${encodeURIComponent(key(prevPath))}` : "";
        const r = (await fetchJson(`${nextUrl}?${q}${prevQ}`)) as { probs?: Array<[string, number]> };
        ranked = markov(snap, seen, key, Array.isArray(r.probs) ? r.probs : [], cfg.calib ?? []);
      } catch {
        ranked = [];
      }
      if (!ranked.length) policy = "fallback";
    }
    if (!ranked.length) ranked = firstVisible(snap, seen, key);
    if (pid !== viewPid) return; // the shopper already left
    const top = ranked.slice(0, 5);
    const probs = top.every((c) => c.p != null) ? top.map((c) => Math.round((c.p as number) * 1e4) / 1e4) : [];
    emit({ t: "pred", pid: viewPid, ts: Date.now(), policy, top: top.map((c) => c.path), probs });
    const ctx = { pid: viewPid, group: current.grp, config: cfg, policy };
    act?.(ranked, ctx);
    opts.onPredict?.(ranked, ctx);
  }

  /** Wait for the DOM to stop changing, then snapshot links and time the navigation. */
  function watch(viewPid: string, viewPath: string, prevPath: string | null, startedAt: number) {
    stopWatch?.();
    let lastChange = performance.now();
    let done = false;
    const finish = (capped: boolean) => {
      if (done) return;
      if (pid !== viewPid) {
        cleanup();
        return;
      }
      const snap = snapshot(viewPath, pathOpts);
      // A page without a single link hasn't rendered yet (e.g. a lazy route
      // still loading with an empty Suspense fallback): keep waiting, up to the cap.
      if (snap.total === 0 && !capped) return;
      done = true;
      cleanup();
      lastLinks = snap.links;
      emit({ t: "links", pid: viewPid, ts: Date.now(), ...snap });
      emit({ t: "ready", pid: viewPid, ts: Date.now(), ms: Math.max(0, Math.round(lastChange - startedAt)), capped });
      if (opts.predict) void predict(viewPid, viewPath, prevPath, snap);
    };
    let quiet = setTimeout(() => finish(false), opts.quietMs);
    const cap = setTimeout(() => finish(true), opts.maxMs);
    const observer = new MutationObserver(() => {
      lastChange = performance.now();
      clearTimeout(quiet);
      quiet = setTimeout(() => finish(false), opts.quietMs);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    const cleanup = () => {
      done = true;
      observer.disconnect();
      clearTimeout(quiet);
      clearTimeout(cap);
      stopWatch = null;
    };
    stopWatch = cleanup;
  }

  function view(kind: ViewKind = "route") {
    const now = Date.now();
    const nextPath = toPath(location.href, pathOpts);
    if (kind !== "load" && nextPath === path) return; // same page (e.g. replaceState for filters not in keepQuery)
    stopWatch?.();
    current = session();
    const clicked = pending && performance.now() - pending.at < CLICK_WINDOW_MS && pending.to === nextPath ? pending : null;
    pending = null;
    if (!nextPath) {
      pid = null;
      path = null;
      lastLinks = [];
      return;
    }
    let prev: string | null;
    if (kind === "load") prev = takeHandoff(store, nextPath, now) ?? current.lastPid;
    else prev = clicked?.from ?? pid;
    const prevPath = pathOf(current, prev);
    pid = randomId();
    path = nextPath;
    lastLinks = [];
    current = rememberView(store, current, pid, nextPath);
    emit({ t: "view", pid, ts: now, path: nextPath, prev, kind });
    // First load: time from the start of the document. Route change: from the click, or now.
    const startedAt = kind === "load" ? 0 : (clicked?.at ?? performance.now());
    watch(pid, nextPath, prevPath, startedAt);
  }

  function onClick(ev: MouseEvent) {
    // defaultPrevented is not checked on purpose: SPA routers cancel the
    // click and navigate by script, and those are the clicks we want.
    if (!pid) return;
    const el = ev.target instanceof Element ? ev.target.closest(LINK_SELECTOR) : null;
    if (!el) return;
    const to = toPath(targetOf(el), pathOpts);
    if (!to || to === path) return;
    const anchorBlank = el instanceof HTMLAnchorElement && el.target === "_blank";
    const newTab = anchorBlank || ev.button === 1 || ev.metaKey || ev.ctrlKey || ev.shiftKey;
    const chrome = isChrome(el);
    emit({
      t: "click",
      pid,
      ts: Date.now(),
      to,
      idx: chrome ? -1 : lastLinks.indexOf(to),
      chrome,
      visible: inViewport(el),
      newTab,
    });
    if (newTab) leaveHandoff(store, to, pid, Date.now());
    else pending = { from: pid, to, at: performance.now() };
  }

  // Middle-click doesn't fire "click" everywhere; auxclick covers it.
  const clickListener = (ev: Event) => onClick(ev as MouseEvent);
  document.addEventListener("click", clickListener, true);
  document.addEventListener("auxclick", clickListener, true);
  cleanups.push(() => {
    document.removeEventListener("click", clickListener, true);
    document.removeEventListener("auxclick", clickListener, true);
  });

  if (opts.autoTrack) {
    const { pushState, replaceState } = history;
    history.pushState = function (...args: Parameters<History["pushState"]>) {
      const r = pushState.apply(this, args);
      view("route");
      return r;
    };
    history.replaceState = function (...args: Parameters<History["replaceState"]>) {
      const r = replaceState.apply(this, args);
      view("route");
      return r;
    };
    const onPop = () => view("back");
    window.addEventListener("popstate", onPop);
    cleanups.push(() => {
      history.pushState = pushState;
      history.replaceState = replaceState;
      window.removeEventListener("popstate", onPop);
    });
  }

  const onHidden = () => {
    if (document.visibilityState === "hidden") queue.flush(true);
  };
  const onPageHide = () => queue.flush(true);
  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("pagehide", onPageHide);
  const timer = setInterval(() => queue.flush(false), opts.flushMs);
  cleanups.push(() => {
    document.removeEventListener("visibilitychange", onHidden);
    window.removeEventListener("pagehide", onPageHide);
    clearInterval(timer);
  });

  view("load");

  return {
    get sessionId() {
      return current.sid;
    },
    get group() {
      return current.grp;
    },
    get pageviewId() {
      return pid;
    },
    view,
    flush: () => queue.flush(false),
    stop() {
      stopWatch?.();
      cleanups.forEach((c) => c());
      queue.flush(true);
    },
  };
}
