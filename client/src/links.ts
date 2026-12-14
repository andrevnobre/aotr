/** Elements that count as a way to another page. `data-nav-target` marks elements that navigate by script (cards without `<a>`). */
export const LINK_SELECTOR = "a[href], [data-nav-target]";
const CHROME_SELECTOR = "header, footer, nav";

export interface PathOptions {
  /** Query parameters that define a page (kept, sorted). Everything else is dropped. */
  keepQuery: string[];
  /** Path prefixes that are never recorded (admin, API...). */
  exclude: string[];
}

const MAX_PATH = 200;

/** Same-origin path, without trailing slash, hash or unlisted query parameters. Null if external or excluded. */
export function toPath(raw: string | null, opts: PathOptions, base = location.href): string | null {
  if (raw == null || raw === "") return null;
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.origin !== new URL(base).origin) return null;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (opts.exclude.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : p + "/"))) return null;
  const kept = opts.keepQuery
    .filter((k) => url.searchParams.has(k))
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(url.searchParams.get(k) ?? "")}`);
  return (kept.length ? `${path}?${kept.join("&")}` : path).slice(0, MAX_PATH);
}

export function targetOf(el: Element): string | null {
  return el.getAttribute("data-nav-target") ?? el.getAttribute("href");
}

export function isChrome(el: Element): boolean {
  return el.closest(CHROME_SELECTOR) != null;
}

export function inViewport(el: Element): boolean {
  const r = el.getBoundingClientRect();
  const w = window.innerWidth || document.documentElement.clientWidth;
  const h = window.innerHeight || document.documentElement.clientHeight;
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < h && r.left < w;
}

export interface Snapshot {
  links: string[];
  visible: string[];
  chrome: string[];
  total: number;
}

export function snapshot(current: string, opts: PathOptions, maxLinks = 150, maxChrome = 80): Snapshot {
  const links: string[] = [];
  const visible: string[] = [];
  const chrome: string[] = [];
  const seen = new Set<string>();
  const seenChrome = new Set<string>();
  let total = 0;
  document.querySelectorAll(LINK_SELECTOR).forEach((el) => {
    const path = toPath(targetOf(el), opts);
    if (!path || path === current) return;
    total += 1;
    if (isChrome(el)) {
      if (!seenChrome.has(path) && chrome.length < maxChrome) {
        seenChrome.add(path);
        chrome.push(path);
      }
      return;
    }
    if (seen.has(path) || links.length >= maxLinks) return;
    seen.add(path);
    links.push(path);
    if (inViewport(el)) visible.push(path);
  });
  return { links, visible, chrome, total };
}
