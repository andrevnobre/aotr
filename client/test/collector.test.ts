import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCollector, type Collector } from "../src/collector";
import type { ClickEvent, LinksEvent, ReadyEvent, ViewEvent } from "../src/events";
import { markVisible, memoryStore, recorder } from "./helpers";

const flushMicrotasks = () => Promise.resolve();

function page(links: string) {
  document.body.innerHTML = `<header><a href="/">Home</a></header><main>${links}</main>`;
}

/** Simulates an SPA router link: cancels the click and pushes the route. */
function routerClick(el: Element, init: MouseEventInit = {}) {
  el.addEventListener("click", (e) => e.preventDefault(), { once: true });
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
}

describe("collector", () => {
  let c: Collector;
  let rec: ReturnType<typeof recorder>;
  let store: ReturnType<typeof memoryStore>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] });
    history.replaceState(null, "", "/list");
    page(`<a href="/p/a" id="a">a</a><div data-nav-target="/p/b" id="b">b</div>`);
    markVisible(document.getElementById("a")!);
    rec = recorder();
    store = memoryStore();
  });

  afterEach(() => {
    c?.stop();
    vi.useRealTimers();
  });

  const start = (extra = {}) =>
    (c = createCollector({ site: "s1", endpoint: "https://ingest.test/collect", store, send: rec.send, random: () => 0.5, ...extra }));

  it("records the first view, then links and ready once the page settles", async () => {
    start();
    vi.advanceTimersByTime(1000);
    c.flush();
    const [view, links, ready] = rec.events() as [ViewEvent, LinksEvent, ReadyEvent];
    expect(view).toMatchObject({ t: "view", path: "/list", prev: null, kind: "load" });
    expect(links).toMatchObject({ t: "links", pid: view.pid, links: ["/p/a", "/p/b"], visible: ["/p/a"], chrome: ["/"] });
    expect(ready).toMatchObject({ t: "ready", pid: view.pid, capped: false });
    expect(rec.batches[0]).toMatchObject({ v: 1, site: "s1", grp: "treatment", sid: c.sessionId });
  });

  it("links a route change to the click that caused it and times it from the click", async () => {
    start();
    vi.advanceTimersByTime(1000);
    const first = c.pageviewId;
    routerClick(document.getElementById("b")!);
    vi.advanceTimersByTime(100);
    history.pushState(null, "", "/p/b");
    vi.advanceTimersByTime(300); // data arrives 400 ms after the click
    page(`<a href="/p/c">c</a>`);
    await flushMicrotasks();
    vi.advanceTimersByTime(1000);
    c.flush();
    const events = rec.events();
    const click = events.find((e) => e.t === "click") as ClickEvent;
    expect(click).toMatchObject({ pid: first, to: "/p/b", idx: 1, chrome: false, visible: false, newTab: false });
    const view = events.filter((e) => e.t === "view")[1] as ViewEvent;
    expect(view).toMatchObject({ path: "/p/b", prev: first, kind: "route" });
    const ready = events.filter((e) => e.t === "ready").find((e) => e.pid === view.pid) as ReadyEvent;
    expect(ready.ms).toBe(400);
  });

  it("ignores replaceState that keeps the same page", () => {
    start();
    history.replaceState(null, "", "/list?sort=price");
    c.flush();
    expect(rec.events().filter((e) => e.t === "view")).toHaveLength(1);
  });

  it("does not record excluded pages, and drops a page's snapshot when the shopper leaves before it settles", () => {
    start({ exclude: ["/admin"] });
    history.pushState(null, "", "/admin/x");
    vi.advanceTimersByTime(2000);
    c.flush();
    const events = rec.events();
    expect(events.filter((e) => e.t === "view").map((e) => (e as ViewEvent).path)).toEqual(["/list"]);
    expect(events.some((e) => e.t === "links")).toBe(false);
  });

  it("hands a new-tab click to the tab it opens", () => {
    start();
    const first = c.pageviewId;
    document.getElementById("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
    c.flush();
    expect(rec.events().find((e) => e.t === "click")).toMatchObject({ newTab: true, to: "/p/a" });
    c.stop();
    // The new tab: same storage, first load on /p/a.
    history.replaceState(null, "", "/p/a");
    rec.batches.length = 0;
    start();
    c.flush();
    expect(rec.events()[0]).toMatchObject({ t: "view", path: "/p/a", kind: "load", prev: first });
  });

  it("links a full page load to the previous page of the same session", () => {
    start();
    const first = c.pageviewId;
    c.stop();
    history.replaceState(null, "", "/p/a");
    rec.batches.length = 0;
    start();
    c.flush();
    expect(rec.events()[0]).toMatchObject({ prev: first });
  });

  it("flushes when the page is hidden, and periodically", () => {
    start();
    expect(rec.batches).toHaveLength(0);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rec.batches).toHaveLength(1);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    vi.advanceTimersByTime(5000);
    expect(rec.batches).toHaveLength(2);
  });

  it("puts the session in the control group with probability = holdout", () => {
    start({ random: () => 0.01 });
    expect(c.group).toBe("control");
  });

  it("restores the History API on stop", () => {
    const push = history.pushState;
    start();
    expect(history.pushState).not.toBe(push);
    c.stop();
    expect(history.pushState).toBe(push);
  });
});
