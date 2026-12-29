import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";

// Cloudflare's Static Assets router does not propagate ctx.access. Embed only
// the known assets so every request reaches the same authorization gate.
const root = "dist";
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};
const files = {};
// Verify the renderer copied from the locked pdfjs-dist package.
const renderer = {
  "pdf.min.mjs":
    "e0be3863c23c8af2305b16548febd58e7f8874a460253317d7771cddbc1c0f6d",
  "pdf.worker.min.mjs":
    "0613f41490dd6aaceed7a93fbbd38c85e6d6aa60474b6588c6e7709cfbe18cb3",
  LICENSE: "0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594",
};
for (const [name, digest] of Object.entries(renderer)) {
  const bytes = readFileSync(`${root}/fuji-reader/${name}`);
  if (createHash("sha256").update(bytes).digest("hex") !== digest)
    throw Error("Expected pdfjs-dist 6.2.108");
}
const assets = readdirSync(`${root}/assets`);
for (const name of assets)
  if (!/^(?:basket-[\w-]+\.svg|index-[\w-]+\.(?:css|js))$/.test(name))
    throw Error("Unexpected build asset");
for (const path of [
  "/index.html",
  "/manifest.webmanifest",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  ...assets.map((name) => `/assets/${name}`),
  ...Object.keys(renderer).map((name) => `/fuji-reader/${name}`),
]) {
  const body = readFileSync(
    root + path,
    path.endsWith(".png") ? "base64" : "utf8",
  );
  files[path] = [types[extname(path)] ?? "text/plain", body];
  // Only Vite's allowlisted assets and the pinned PDF.js modules are reusable.
  if (path.startsWith("/assets/") || path.endsWith(".mjs"))
    files[path].push(`"${createHash("sha256").update(body).digest("hex")}"`);
}
mkdirSync(".worker", { recursive: true });
writeFileSync(
  ".worker/index.mjs",
  `import {serve} from "../src/worker.ts";
const files=${JSON.stringify(files)};
for (const file of Object.values(files)) {
  if (file[0] === "image/png") file[1] = Uint8Array.from(atob(file[1]), c => c.charCodeAt(0));
}
export default {fetch(req,env,ctx){return serve(req,env,ctx,files)}};
`,
);
