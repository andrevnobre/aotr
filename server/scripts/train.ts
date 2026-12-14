// Builds today's model for every active site (what the daily cron does). Usage: DATABASE_URL=... npm run train
import { build } from "../lib/build.ts";
import { db } from "../lib/db.ts";
import { activeSites, loadViews, saveModel } from "../lib/store.ts";

for (const s of await activeSites(db())) {
  const rows = await loadViews(db(), s.key);
  const { model, stats } = build(rows, { canon: s.canon, beta1: s.beta1, beta2: s.beta2, now: Date.now() });
  await saveModel(db(), s.key, model, stats);
  console.log(s.key, JSON.stringify(stats));
}
