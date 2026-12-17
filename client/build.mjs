import { build } from "esbuild";

// Build id sent with every batch (`sv`), so data from old cached scripts can be told apart.
const build_id = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
const common = { bundle: true, minify: true, target: "es2020", sourcemap: true, define: { __AOTR_BUILD__: JSON.stringify(build_id) } };
// ESM for apps that bundle it; IIFE for a plain <script> tag (auto-starts from data-* attributes).
await build({ ...common, entryPoints: ["src/index.ts"], format: "esm", outfile: "dist/aotr.mjs" });
await build({ ...common, entryPoints: ["src/auto.ts"], format: "iife", outfile: "dist/aotr.js" });
