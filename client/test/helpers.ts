import type { KeyValueStore } from "../src/session";
import type { Batch } from "../src/events";

/** jsdom has no layout: every rect is empty. Give an element a visible box. */
export function markVisible(el: Element): void {
  el.getBoundingClientRect = () => ({ x: 0, y: 0, top: 10, left: 10, bottom: 50, right: 200, width: 190, height: 40, toJSON: () => ({}) }) as DOMRect;
}

export function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

export function recorder() {
  const batches: Batch[] = [];
  const send = (_url: string, body: string) => {
    batches.push(JSON.parse(body));
    return true;
  };
  return { batches, send, events: () => batches.flatMap((b) => b.events) };
}
