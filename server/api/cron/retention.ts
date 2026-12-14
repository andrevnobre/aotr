import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../../lib/db.ts";
import { purgeOld } from "../../lib/retention.ts";

/** Daily: delete events received more than RETENTION_DAYS ago (default 180). */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).end();
  const days = Number(process.env.RETENTION_DAYS ?? 180);
  const deleted = await purgeOld(db(), days);
  console.log("retention:", JSON.stringify(deleted));
  return res.status(200).json(deleted);
}
