import type { VercelRequest, VercelResponse } from "@vercel/node";
import { build } from "../../lib/build.ts";
import { db } from "../../lib/db.ts";
import { activeSites, loadViews, saveModel } from "../../lib/store.ts";

/** Daily: rebuild and calibrate every active site's model (study note 07, section 5). */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).end();
  const d = db();
  const out: Record<string, unknown> = {};
  for (const s of await activeSites(d)) {
    const rows = await loadViews(d, s.key);
    const { model, stats } = build(rows, { canon: s.canon, beta1: s.beta1, beta2: s.beta2, now: Date.now() });
    await saveModel(d, s.key, model, stats);
    out[s.key] = stats;
  }
  console.log("train:", JSON.stringify(out));
  return res.status(200).json(out);
}
