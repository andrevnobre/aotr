import type { Batch, CollectorEvent, Group } from "./events";

declare const __AOTR_BUILD__: string | undefined;
/** Script build, injected by build.mjs; "dev" in tests and unbundled use. */
export const SCRIPT_BUILD: string = typeof __AOTR_BUILD__ === "string" ? __AOTR_BUILD__ : "dev";

/** Sends one serialized batch. Returns false if the browser refused it. */
export type Sender = (url: string, body: string, closing: boolean) => boolean;

/**
 * `text/plain` keeps it a simple CORS request (no preflight); the server
 * parses JSON anyway. Beacons survive the page closing; keepalive fetch is
 * the fallback when beacons are disabled.
 */
export const browserSender: Sender = (url, body) => {
  try {
    if (navigator.sendBeacon?.(url, new Blob([body], { type: "text/plain" }))) return true;
  } catch {
    // fall through
  }
  try {
    void fetch(url, { method: "POST", body, keepalive: true, headers: { "content-type": "text/plain" } }).catch(
      () => undefined,
    );
    return true;
  } catch {
    return false;
  }
};

/** Beacon payloads in flight are limited to ~64 KiB; stay well below. */
const MAX_BODY = 48_000;

export interface QueueOptions {
  endpoint: string;
  site: string;
  session: () => { sid: string; grp: Group };
  send: Sender;
  /** Flush when this many events are waiting. */
  maxEvents?: number;
}

export class Queue {
  private events: CollectorEvent[] = [];

  constructor(private opts: QueueOptions) {}

  push(e: CollectorEvent): void {
    this.events.push(e);
    if (this.events.length >= (this.opts.maxEvents ?? 20)) this.flush(false);
  }

  get size(): number {
    return this.events.length;
  }

  flush(closing: boolean): void {
    if (!this.events.length) return;
    const pending = this.events;
    this.events = [];
    const { sid, grp } = this.opts.session();
    // Split into bodies under the beacon limit.
    let chunk: CollectorEvent[] = [];
    const send = (events: CollectorEvent[]) => {
      if (!events.length) return;
      const batch: Batch = { v: 1, site: this.opts.site, sid, grp, sv: SCRIPT_BUILD, sent: Date.now(), events };
      this.opts.send(this.opts.endpoint, JSON.stringify(batch), closing);
    };
    let size = 0;
    for (const e of pending) {
      const n = JSON.stringify(e).length;
      if (chunk.length && size + n > MAX_BODY) {
        send(chunk);
        chunk = [];
        size = 0;
      }
      chunk.push(e);
      size += n;
    }
    send(chunk);
  }
}
