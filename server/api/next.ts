import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../lib/db.ts";
import { distribution } from "../lib/model.ts";
import { latestModel } from "../lib/store.ts";

const one = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : "");

/**
 * GET /next?site=KEY&cur=PAGE_KEY[&prev=PAGE_KEY]
 * Backoff probabilities of the next page after (prev, cur), uncalibrated and
 * unrestricted: the browser restricts them to the links on its page. The same
 * URL for every shopper on that page, so the CDN serves it.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const site = one(req.query.site);
  const cur = one(req.query.cur);
  const prev = one(req.query.prev) || null;
  if (!site || !cur || cur.length > 200 || (prev && prev.length > 200)) return res.status(400).end();
  res.setHeader("Access-Control-Allow-Origin", "*");
  const m = await latestModel(db(), site);
  if (!m) {
    res.setHeader("Cache-Control", "public, s-maxage=300");
    return res.status(200).json({ built: null, probs: [] });
  }
  const { body } = m;
  const probs = distribution(body.counts, prev, cur, body.beta1, body.beta2, body.top).map(
    ([k, p]) => [k, Math.round(p * 1e5) / 1e5] as [string, number],
  );
  // A model is rebuilt daily: an hour of CDN cache, a day of stale while revalidating.
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400");
  return res.status(200).json({ built: m.built, probs });
}
