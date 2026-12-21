import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";

// Cloudflare's Static Assets router does not propagate ctx.access. Embed only
// the known text assets so every request reaches the same authorization gate.
const root = "dist";
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".svg": "image/svg+xml",
};
const files = {};
// Verify the renderer copied from the locked pdfjs-dist package.
const renderer = {
  "pdf.min.mjs":
    "2221020ea508479dcc1221f36f2731656339230097c69ba1f78802832c0ad685",
  "pdf.worker.min.mjs":
    "51a2fd1ea47f1a9b0814e65e0c336c739c54957795ee774e8f93cb81e8028dd1",
  LICENSE: "0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594",
};
for (const [name, digest] of Object.entries(renderer)) {
  const bytes = readFileSync(`${root}/fuji-reader/${name}`);
  if (createHash("sha256").update(bytes).digest("hex") !== digest)
    throw Error("Expected pdfjs-dist 5.6.205");
}
const assets = readdirSync(`${root}/assets`);
for (const name of assets)
  if (!/^(?:basket-[\w-]+\.svg|index-[\w-]+\.(?:css|js))$/.test(name))
    throw Error("Unexpected build asset");
for (const path of [
  "/index.html",
  ...assets.map((name) => `/assets/${name}`),
  ...Object.keys(renderer).map((name) => `/fuji-reader/${name}`),
]) {
  files[path] = [
    types[extname(path)] ?? "text/plain",
    readFileSync(root + path, "utf8"),
  ];
}
mkdirSync(".worker", { recursive: true });
writeFileSync(
  ".worker/index.mjs",
  `import {serve} from "../src/worker.ts";
const files=${JSON.stringify(files)};
export default {fetch(req,env,ctx){return serve(req,env,ctx,files)}};
`,
);
