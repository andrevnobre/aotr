/**
 * Plain <script> entry:
 *
 *   <script src=".../aotr.js" data-site="SITE_KEY" data-endpoint="https://.../collect"
 *           data-exclude="/admin,/api" data-keep-query="categoria" defer></script>
 *
 * Starts the collector and exposes it as `window.aotr`.
 */
import { createCollector, type Collector } from "./collector";

declare global {
  interface Window {
    aotr?: Collector;
  }
}

const script = document.currentScript as HTMLScriptElement | null;
const d = script?.dataset ?? {};
const list = (v?: string) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

if (d.site && d.endpoint && !window.aotr) {
  window.aotr = createCollector({
    site: d.site,
    endpoint: d.endpoint,
    exclude: list(d.exclude),
    keepQuery: list(d.keepQuery),
    holdout: d.holdout ? Number(d.holdout) : undefined,
  });
}
