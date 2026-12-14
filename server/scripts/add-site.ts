// Registers or updates a site. Usage:
//   DATABASE_URL=... npm run site:add -- <key> "<name>" <origin1,origin2> [holdout]
import { neon } from "@neondatabase/serverless";

const [key, name, origins, holdout = "0.1"] = process.argv.slice(2);
if (!key || !name || !origins) throw new Error('usage: site:add <key> "<name>" <origin1,origin2> [holdout]');
const list = origins.split(",").map((o) => o.trim().replace(/\/+$/, ""));
for (const o of list) if (!/^https?:\/\/[^/]+$/.test(o)) throw new Error(`not an origin: ${o}`);
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const sql = neon(url);
await sql.query(
  `insert into sites (key, name, origins, holdout) values ($1, $2, $3, $4)
   on conflict (key) do update set name = excluded.name, origins = excluded.origins, holdout = excluded.holdout`,
  [key, name, list, Number(holdout)],
);
console.log(`site ${key}: ${list.join(", ")} (holdout ${holdout})`);
