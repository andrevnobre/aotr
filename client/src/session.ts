import type { Group } from "./events";

/** A session ends after this long without activity (same rule as Phase 0). */
export const SESSION_IDLE_MS = 30 * 60 * 1000;

const KEY = "aotr:session";
const MAX_PAGES = 200;
const MAX_RECENT = 20;

export interface Session {
  sid: string;
  grp: Group;
  /** Last activity, epoch ms. */
  seen: number;
  /** Last page view in this session, so a full page load can link back. */
  lastPid: string | null;
  /** Paths viewed in this session (capped): never candidates for prediction. */
  pages: string[];
  /** Recent page views [pid, path], to find the path of `prev`. */
  recent: Array<[string, string]>;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function randomId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** localStorage when usable (shared by tabs), otherwise memory for this page only. */
export function defaultStore(): KeyValueStore {
  try {
    const s = globalThis.localStorage;
    const probe = "aotr:probe";
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch {
    const mem = new Map<string, string>();
    return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) };
  }
}

function read(store: KeyValueStore): Session | null {
  try {
    const raw = store.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Session>;
    if (typeof s.sid !== "string" || (s.grp !== "treatment" && s.grp !== "control") || typeof s.seen !== "number") {
      return null;
    }
    return {
      sid: s.sid,
      grp: s.grp,
      seen: s.seen,
      lastPid: typeof s.lastPid === "string" ? s.lastPid : null,
      pages: Array.isArray(s.pages) ? s.pages : [],
      recent: Array.isArray(s.recent) ? s.recent : [],
    };
  } catch {
    return null;
  }
}

function write(store: KeyValueStore, s: Session) {
  try {
    store.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage full or blocked: the session still works for this page
  }
}

/**
 * The current session, started or rotated if needed, with `seen` set to
 * `now`. The holdout group is drawn once, when the session starts.
 */
export function touchSession(
  store: KeyValueStore,
  now: number,
  holdout: number,
  random: () => number = Math.random,
): Session {
  const old = read(store);
  const s: Session =
    old && now - old.seen < SESSION_IDLE_MS
      ? { ...old, seen: now }
      : {
          sid: randomId(),
          grp: random() < holdout ? "control" : "treatment",
          seen: now,
          lastPid: null,
          pages: [],
          recent: [],
        };
  write(store, s);
  return s;
}

/** Records a page view in the session and returns the updated session. */
export function rememberView(store: KeyValueStore, session: Session, pid: string, path: string): Session {
  const fresh = read(store) ?? session;
  const s: Session = {
    ...fresh,
    lastPid: pid,
    pages: fresh.pages.includes(path) ? fresh.pages : [...fresh.pages, path].slice(-MAX_PAGES),
    recent: [...fresh.recent, [pid, path] as [string, string]].slice(-MAX_RECENT),
  };
  write(store, s);
  return s;
}

export function pathOf(session: Session, pid: string | null): string | null {
  if (!pid) return null;
  for (const [p, path] of session.recent) if (p === pid) return path;
  return null;
}

const HANDOFF_KEY = "aotr:handoff";
const HANDOFF_MS = 15_000;

/** Before a link opens in a new tab: tell that tab which page it came from. */
export function leaveHandoff(store: KeyValueStore, path: string, pid: string, now: number): void {
  try {
    store.setItem(HANDOFF_KEY, JSON.stringify({ path, pid, t: now }));
  } catch {
    // ignore
  }
}

/** On a first load: the page view that opened this tab, if it was just handed off for this path. */
export function takeHandoff(store: KeyValueStore, path: string, now: number): string | null {
  try {
    const raw = store.getItem(HANDOFF_KEY);
    if (!raw) return null;
    const h = JSON.parse(raw) as { path: string; pid: string; t: number };
    if (h.path !== path || now - h.t > HANDOFF_MS) return null;
    store.setItem(HANDOFF_KEY, "{}");
    return h.pid;
  } catch {
    return null;
  }
}
