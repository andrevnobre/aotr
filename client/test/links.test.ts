import { beforeEach, describe, expect, it } from "vitest";
import { snapshot, toPath } from "../src/links";
import { markVisible } from "./helpers";

const opts = { keepQuery: ["cat"], exclude: ["/admin", "/api"] };
const base = "https://shop.test/x";

describe("toPath", () => {
  it("keeps internal paths, without trailing slash, hash or unlisted query", () => {
    expect(toPath("/p/1/", opts, base)).toBe("/p/1");
    expect(toPath("/p/1?utm=a&q=private#top", opts, base)).toBe("/p/1");
    expect(toPath("https://shop.test/", opts, base)).toBe("/");
    expect(toPath("rel", opts, base)).toBe("/rel");
  });

  it("keeps listed query parameters", () => {
    expect(toPath("/list?q=x&cat=7", opts, base)).toBe("/list?cat=7");
  });

  it("drops external, excluded and invalid targets", () => {
    expect(toPath("https://other.test/p", opts, base)).toBeNull();
    expect(toPath("mailto:a@b.c", opts, base)).toBeNull();
    expect(toPath("/admin", opts, base)).toBeNull();
    expect(toPath("/admin/products", opts, base)).toBeNull();
    expect(toPath("/administration", opts, base)).toBe("/administration");
    expect(toPath("", opts, base)).toBeNull();
    expect(toPath(null, opts, base)).toBeNull();
  });
});

describe("snapshot", () => {
  beforeEach(() => {
    history.replaceState(null, "", "/list");
    document.body.innerHTML = `
      <header><a href="/">Home</a><a href="/cart">Cart</a></header>
      <main>
        <a href="/list">self</a>
        <a href="https://ext.test/">external</a>
        <div data-nav-target="/p/a" id="a">card a</div>
        <a href="/p/b?x=1">b</a>
        <a href="/p/a">dup</a>
        <a href="/admin/x">admin</a>
        <div data-nav-target="/p/c" id="c">below</div>
      </main>
      <footer><a href="/about">About</a><a href="/cart">dup chrome</a></footer>`;
    markVisible(document.getElementById("a")!);
    markVisible(document.querySelector('a[href="/p/b?x=1"]')!);
  });

  it("separates content links from header/footer and records what was visible", () => {
    const s = snapshot("/list", opts);
    expect(s.links).toEqual(["/p/a", "/p/b", "/p/c"]);
    expect(s.visible).toEqual(["/p/a", "/p/b"]);
    expect(s.chrome).toEqual(["/", "/cart", "/about"]);
    expect(s.total).toBe(8);
  });

  it("caps the number of links", () => {
    expect(snapshot("/list", opts, 2).links).toEqual(["/p/a", "/p/b"]);
  });
});
