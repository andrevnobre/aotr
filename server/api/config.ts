import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../lib/db.ts";
import { effectivePolicy, latestModel, siteSettings } from "../lib/store.ts";

/**
 * GET /config?site=KEY: what the browser needs to predict and act.
 * `enabled` is the remote switch for speculation (P1-4): flipping it in the
 * database takes effect within the cache time, without a deploy.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const site = typeof req.query.site === "string" ? req.query.site : "";
  if (!site) return res.status(400).end();
  res.setHeader("Access-Control-Allow-Origin", "*");
  const d = db();
  const s = await siteSettings(d, site);
  if (!s || !s.active) {
    res.setHeader("Cache-Control", "public, s-maxage=300");
    return res.status(404).end();
  }
  const m = await latestModel(d, site);
  const policy = effectivePolicy(s, m);
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=600");
  return res.status(200).json({
    v: 1,
    policy,
    enabled: s.enabled,
    budget: s.budget,
    threshold: s.threshold,
    holdout: s.holdout,
    canon: s.canon,
    skip: s.skip ?? [],
    calib: policy === "markov2" ? m!.body.calib : [],
    built: m?.built ?? null,
  });
}
