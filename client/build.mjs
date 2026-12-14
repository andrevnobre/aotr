import { build } from "esbuild";

const common = { bundle: true, minify: true, target: "es2020", sourcemap: true };
// ESM for apps that bundle it; IIFE for a plain <script> tag (auto-starts from data-* attributes).
await build({ ...common, entryPoints: ["src/index.ts"], format: "esm", outfile: "dist/aotr.mjs" });
await build({ ...common, entryPoints: ["src/auto.ts"], format: "iife", outfile: "dist/aotr.js" });
