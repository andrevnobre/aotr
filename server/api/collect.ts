import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../lib/db.ts";
import { ingest } from "../lib/ingest.ts";
import { MAX_BODY_BYTES } from "../lib/validate.ts";

/** POST /collect: one batch from the collector (docs/collector.md). Always answers without a body. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
  if (req.method === "OPTIONS") {
    // Not needed by the collector (text/plain is a simple request), answered for other clients.
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST");
    res.setHeader("Access-Control-Allow-Headers", "content-type");
    res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }
  if (req.method !== "POST") return res.status(405).end();

  const body = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body ?? null);
  if (body.length > MAX_BODY_BYTES) return res.status(413).end();

  try {
    const result = await ingest(db(), body, origin);
    if (result.status === 204) {
      res.setHeader("Access-Control-Allow-Origin", result.origin);
      res.setHeader("Vary", "Origin");
      if (result.dropped) console.warn(`collect: dropped ${result.dropped} invalid event(s)`);
    } else {
      console.warn(`collect: ${result.status} ${result.error}`);
    }
    return res.status(result.status).end();
  } catch (err) {
    console.error("collect: failed", err);
    return res.status(500).end();
  }
}
