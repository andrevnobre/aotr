// Real-browser check: serves e2e/spa.html for every path, receives beacons on /collect.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const html = readFileSync(new URL("./spa.html", import.meta.url));
const js = readFileSync(new URL("../dist/aotr.js", import.meta.url));
const batches = [];
const server = createServer((req, res) => {
  if (req.url === "/collect" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => { batches.push({ type: req.headers["content-type"], ...JSON.parse(body) }); res.end(); });
    return;
  }
  if (req.url === "/aotr.js") return res.end(js);
  if (req.url.startsWith("/config")) {
    res.setHeader("content-type", "application/json");
    return res.end(JSON.stringify({ v: 1, policy: "markov2", enabled: true, budget: 2, threshold: 0.1, holdout: 0.1, canon: [], calib: [], built: null }));
  }
  if (req.url.startsWith("/next")) {
    res.setHeader("content-type", "application/json");
    const cur = new URL(req.url, "http://x").searchParams.get("cur");
    return res.end(JSON.stringify({ probs: cur === "/list" ? [["/p/b", 0.6], ["/p/a", 0.2]] : [] }));
  }
  res.setHeader("content-type", "text/html");
  res.end(html);
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
await page.goto(base + "/list");
await page.waitForTimeout(1800);
console.log("handler calls on /list:", JSON.stringify(await page.evaluate(() => window.__prefetched)));
await page.click("#b");
await page.waitForTimeout(1800);
await page.click("#c");
await page.waitForTimeout(300);
await page.goBack();
await page.waitForTimeout(1800);
await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // visible: no flush
await page.goto(base + "/list?rules");
await page.waitForTimeout(1800);
console.log("speculation rules on /list?rules:", await page.evaluate(() => document.getElementById("aotr-speculation-rules")?.textContent ?? "none"));
await page.goto("about:blank"); // leaving the site: pagehide/hidden → beacon
await new Promise((r) => setTimeout(r, 500));
await browser.close();
server.close();

const events = batches.flatMap((b) => b.events);
console.log("batches:", batches.length, "content-type:", [...new Set(batches.map((b) => b.type))].join(","), "groups:", [...new Set(batches.map((b) => b.grp))].join(","));
for (const e of events) {
  const { t, pid, ts, ...rest } = e;
  console.log(t.padEnd(5), pid.slice(0, 8), JSON.stringify(rest).replace(/"([0-9a-f]{8})[0-9a-f-]{28}"/g, '"$1"'));
}
