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

  const noConfig = () => Promise.reject(new Error("offline"));
  const start = (extra = {}) =>
    (c = createCollector({
      site: "s1",
      endpoint: "https://ingest.test/collect",
      store,
      send: rec.send,
      random: () => 0.5,
      fetchJson: noConfig,
      ...extra,
    }));

  it("records the first view, then links and ready once the page settles", async () => {
    start();
    vi.advanceTimersByTime(1000);
    c.flush();
    const [view, links, ready] = rec.events() as [ViewEvent, LinksEvent, ReadyEvent];
    expect(view).toMatchObject({ t: "view", path: "/list", prev: null, kind: "load" });
    expect(links).toMatchObject({ t: "links", pid: view.pid, links: ["/p/a", "/p/b"], visible: ["/p/a"], chrome: ["/"] });
    expect(ready).toMatchObject({ t: "ready", pid: view.pid, capped: false });
    expect(rec.batches[0]).toMatchObject({ v: 1, site: "s1", grp: "treatment", sv: "dev", sid: c.sessionId });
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

  it("waits for a page that renders nothing for a while (lazy route), instead of logging it empty", async () => {
    document.body.innerHTML = "";
    start();
    vi.advanceTimersByTime(2500); // quiet, but nothing rendered yet
    page(`<a href="/p/a">a</a>`);
    await flushMicrotasks();
    vi.advanceTimersByTime(1000);
    c.flush();
    const links = rec.events().filter((e) => e.t === "links") as LinksEvent[];
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ links: ["/p/a"], chrome: ["/"] });
    expect(rec.events().find((e) => e.t === "ready")).toMatchObject({ ms: 2500, capped: false });
  });

  it("gives up at the cap on a page with no links at all", () => {
    document.body.innerHTML = "<main>no links here</main>";
    start();
    vi.advanceTimersByTime(8000);
    c.flush();
    expect(rec.events().find((e) => e.t === "ready")).toMatchObject({ capped: true });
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

  it("keeps the default holdout when the option is passed as undefined (script tag without data-holdout)", () => {
    start({ random: () => 0.01, holdout: undefined });
    expect(c.group).toBe("control");
  });

  const config = (over = {}) => ({
    v: 1, policy: "first-visible", enabled: false, budget: 2, threshold: 0.1, holdout: 0.1,
    canon: [["^(/p/[^/]+)/.*$", "$1"]], calib: [], built: null, ...over,
  });
  const settle = async () => {
    vi.advanceTimersByTime(1000);
    await vi.waitFor(() => undefined);
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  it("logs the no-model ranking once the page settles: visible first, then the rest, then header", async () => {
    const seen: unknown[] = [];
    start({ fetchJson: async () => config(), onPredict: (r: unknown, ctx: unknown) => seen.push([r, ctx]) });
    await settle();
    c.flush();
    const pred = rec.events().find((e) => e.t === "pred");
    expect(pred).toMatchObject({ policy: "first-visible", top: ["/p/a", "/p/b", "/"], probs: [] });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject([expect.any(Array), { group: "treatment", policy: "first-visible" }]);
  });

  it("uses the model when configured: restricted to the page, calibrated, and excluding seen pages", async () => {
    const urls: string[] = [];
    const fetchJson = async (url: string) => {
      urls.push(url);
      if (url.includes("/config")) return config({ policy: "markov2", calib: [[0, 0], [1, 0.5]] });
      return { probs: [["/p/elsewhere", 0.5], ["/p/b", 0.3], ["/p/a", 0.1], ["/list", 0.1]] };
    };
    history.replaceState(null, "", "/list");
    page(`<a href="/p/a/slug" id="a">a</a><div data-nav-target="/p/b/slug">b</div>`);
    start({ fetchJson });
    await settle();
    c.flush();
    const pred = rec.events().find((e) => e.t === "pred");
    // /list is the current page (seen); /p/elsewhere is not on the page. 0.3/0.4 = 0.75 → calibrated 0.375.
    expect(pred).toMatchObject({ policy: "markov2", top: ["/p/b/slug", "/p/a/slug"], probs: [0.375, 0.125] });
    expect(urls).toContain("https://ingest.test/next?site=s1&cur=%2Flist");
  });

  it("falls back to the no-model ranking when the model has nothing for the page", async () => {
    const fetchJson = async (url: string) => (url.includes("/config") ? config({ policy: "markov2" }) : { probs: [] });
    start({ fetchJson });
    await settle();
    c.flush();
    expect(rec.events().find((e) => e.t === "pred")).toMatchObject({ policy: "fallback", top: ["/p/a", "/p/b", "/"] });
  });

  it("sends the previous page's key to the model after a route change", async () => {
    const urls: string[] = [];
    const fetchJson = async (url: string) => {
      urls.push(url);
      return url.includes("/config") ? config({ policy: "markov2" }) : { probs: [["/p/c", 1]] };
    };
    start({ fetchJson });
    await settle();
    routerClick(document.getElementById("a")!);
    history.pushState(null, "", "/p/a/some-slug");
    page(`<a href="/p/c/x">c</a><a href="/list">back to list</a>`);
    await settle();
    c.flush();
    expect(urls).toContain("https://ingest.test/next?site=s1&cur=%2Fp%2Fa&prev=%2Flist");
    const preds = rec.events().filter((e) => e.t === "pred");
    expect(preds[1]).toMatchObject({ top: ["/p/c/x"] }); // /list was seen: not a candidate
  });

  it("restores the History API on stop", () => {
    const push = history.pushState;
    start();
    expect(history.pushState).not.toBe(push);
    c.stop();
    expect(history.pushState).toBe(push);
  });
});
