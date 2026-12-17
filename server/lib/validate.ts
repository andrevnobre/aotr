/**
 * Validation of collector batches (wire format v1, docs/collector.md).
 * The envelope must be valid or the batch is rejected; single bad events are dropped.
 */

export const MAX_BODY_BYTES = 64 * 1024;
const MAX_EVENTS = 100;
const MAX_ID = 64;
const MAX_PATH = 200;

export type Group = "treatment" | "control";

export type Event =
  | { t: "view"; pid: string; ts: number; path: string; prev: string | null; kind: "load" | "route" | "back" }
  | { t: "links"; pid: string; ts: number; links: string[]; visible: string[]; chrome: string[]; total: number }
  | { t: "ready"; pid: string; ts: number; ms: number; capped: boolean }
  | { t: "click"; pid: string; ts: number; to: string; idx: number; chrome: boolean; visible: boolean; newTab: boolean }
  | { t: "pred"; pid: string; ts: number; policy: string; top: string[]; probs: number[] }
  | { t: "spec"; pid: string; ts: number; mode: string; paths: string[]; acted: boolean; reason: string };

const SPEC_MODES = new Set(["handler", "rules", "none"]);
const SPEC_REASONS = new Set(["ok", "control", "off", "save-data", "no-handler", "none-eligible"]);

export interface Batch {
  site: string;
  sid: string;
  grp: Group;
  /** Script build (`sv`); null from scripts built before it was sent. */
  sv: string | null;
  events: Event[];
  dropped: number;
}

export type ParseResult = { ok: true; batch: Batch } | { ok: false; error: string };

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= MAX_ID;
const isPath = (v: unknown): v is string => typeof v === "string" && v.startsWith("/") && v.length <= MAX_PATH;
const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
/** Epoch ms between 2020 and 2100: anything else is a broken clock or garbage. */
const isTs = (v: unknown): v is number => typeof v === "number" && v > 1.577e12 && v < 4.1e12;
const isPaths = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(isPath);

function parseEvent(e: unknown): Event | null {
  if (!isObj(e) || !isId(e.pid) || !isTs(e.ts)) return null;
  const { pid, ts } = e;
  switch (e.t) {
    case "view":
      if (!isPath(e.path) || !(e.prev === null || isId(e.prev))) return null;
      if (e.kind !== "load" && e.kind !== "route" && e.kind !== "back") return null;
      return { t: "view", pid, ts, path: e.path, prev: e.prev, kind: e.kind };
    case "links":
      if (!isPaths(e.links, 150) || !isPaths(e.visible, 150) || !isPaths(e.chrome, 80)) return null;
      if (!isInt(e.total, 0, 100_000)) return null;
      return { t: "links", pid, ts, links: e.links, visible: e.visible, chrome: e.chrome, total: e.total };
    case "ready":
      if (!isInt(e.ms, 0, 600_000) || !isBool(e.capped)) return null;
      return { t: "ready", pid, ts, ms: e.ms, capped: e.capped };
    case "click":
      if (!isPath(e.to) || !isInt(e.idx, -1, 1000)) return null;
      if (!isBool(e.chrome) || !isBool(e.visible) || !isBool(e.newTab)) return null;
      return { t: "click", pid, ts, to: e.to, idx: e.idx, chrome: e.chrome, visible: e.visible, newTab: e.newTab };
    case "pred":
      if (typeof e.policy !== "string" || !/^[a-z0-9-]{1,32}$/.test(e.policy) || !isPaths(e.top, 10)) return null;
      if (!Array.isArray(e.probs) || e.probs.length > 10 || !e.probs.every((p) => typeof p === "number" && p >= 0 && p <= 1)) {
        return null;
      }
      return { t: "pred", pid, ts, policy: e.policy, top: e.top, probs: e.probs };
    case "spec":
      if (typeof e.mode !== "string" || !SPEC_MODES.has(e.mode) || !isPaths(e.paths, 10) || !isBool(e.acted)) return null;
      if (typeof e.reason !== "string" || !SPEC_REASONS.has(e.reason)) return null;
      return { t: "spec", pid, ts, mode: e.mode, paths: e.paths, acted: e.acted, reason: e.reason };
    default:
      return null;
  }
}

export function parseBatch(body: string): ParseResult {
  if (body.length > MAX_BODY_BYTES) return { ok: false, error: "too large" };
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return { ok: false, error: "not json" };
  }
  if (!isObj(raw) || raw.v !== 1) return { ok: false, error: "bad version" };
  if (!isId(raw.site) || !isId(raw.sid)) return { ok: false, error: "bad envelope" };
  if (raw.grp !== "treatment" && raw.grp !== "control") return { ok: false, error: "bad group" };
  if (raw.sv !== undefined && !isId(raw.sv)) return { ok: false, error: "bad envelope" };
  if (!Array.isArray(raw.events) || raw.events.length === 0 || raw.events.length > MAX_EVENTS) {
    return { ok: false, error: "bad events" };
  }
  const events: Event[] = [];
  for (const e of raw.events) {
    const parsed = parseEvent(e);
    if (parsed) events.push(parsed);
  }
  return {
    ok: true,
    batch: { site: raw.site, sid: raw.sid, grp: raw.grp, sv: raw.sv ?? null, events, dropped: raw.events.length - events.length },
  };
}
