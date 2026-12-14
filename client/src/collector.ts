import type { CollectorEvent, Group, ViewKind } from "./events";
import { LINK_SELECTOR, inViewport, isChrome, snapshot, targetOf, toPath, type PathOptions } from "./links";
import {
  defaultStore,
  leaveHandoff,
  randomId,
  rememberPid,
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
  /** For tests. */
  store?: KeyValueStore;
  send?: Sender;
  random?: () => number;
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
    ...options,
  };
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

  /** Wait for the DOM to stop changing, then snapshot links and time the navigation. */
  function watch(viewPid: string, viewPath: string, startedAt: number) {
    stopWatch?.();
    let lastChange = performance.now();
    let done = false;
    const finish = (capped: boolean) => {
      if (done) return;
      done = true;
      cleanup();
      if (pid !== viewPid) return;
      const snap = snapshot(viewPath, pathOpts);
      lastLinks = snap.links;
      emit({ t: "links", pid: viewPid, ts: Date.now(), ...snap });
      emit({ t: "ready", pid: viewPid, ts: Date.now(), ms: Math.max(0, Math.round(lastChange - startedAt)), capped });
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
    pid = randomId();
    path = nextPath;
    lastLinks = [];
    rememberPid(store, pid);
    current = { ...current, lastPid: pid };
    emit({ t: "view", pid, ts: now, path: nextPath, prev, kind });
    // First load: time from the start of the document. Route change: from the click, or now.
    const startedAt = kind === "load" ? 0 : (clicked?.at ?? performance.now());
    watch(pid, nextPath, startedAt);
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
