import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../lib/db.ts";
import { measure } from "../lib/measure.ts";
import { dailyVolume, latestModel, loadNavigations, loadSpecs, sessionCounts, siteSettings } from "../lib/store.ts";

/**
 * GET /report?site=KEY&days=28 (Authorization: Bearer REPORT_TOKEN)
 * Holdout measurement, model stats and daily volume for one site.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const token = process.env.REPORT_TOKEN;
  if (!token || req.headers.authorization !== `Bearer ${token}`) return res.status(401).end();
  const site = typeof req.query.site === "string" ? req.query.site : "";
  const days = Math.min(180, Math.max(1, Number(req.query.days ?? 28) || 28));
  const d = db();
  const s = await siteSettings(d, site);
  if (!s) return res.status(404).end();
  const to = new Date();
  const w = { from: new Date(to.getTime() - days * 86_400_000), to };
  const [navs, specs, sessions, volume, model] = await Promise.all([
    loadNavigations(d, site, w),
    loadSpecs(d, site, w),
    sessionCounts(d, site, w),
    dailyVolume(d, site, w),
    latestModel(d, site),
  ]);
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    site,
    window: { from: w.from.toISOString(), to: w.to.toISOString(), days },
    settings: { policy: s.policy, enabled: s.enabled, budget: s.budget, threshold: s.threshold, holdout: s.holdout },
    model: model ? { built: model.built, stats: model.stats } : null,
    volume,
    report: measure(navs, specs, sessions, { canon: s.canon, holdout: s.holdout }),
  });
}
