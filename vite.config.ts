import { copyFileSync, cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig } from "vite";
import { listings } from "./server.ts";

export default defineConfig(({ isPreview, mode }) => {
  // 描画対象は富士ガーデンの公式 PDF のみ。アップロードもファイルの永続保存も行わない。
  const publicDir = "node_modules/.official-viewer";
  if (!isPreview && mode !== "test") {
    cpSync("src/pwa", publicDir, { recursive: true });
    const src = dirname(
      createRequire(import.meta.url).resolve("pdfjs-dist/package.json"),
    );
    const target = join(publicDir, "fuji-reader");
    mkdirSync(target, { recursive: true });
    for (const file of ["pdf.min.mjs", "pdf.worker.min.mjs"])
      copyFileSync(join(src, "build", file), join(target, file));
    copyFileSync(join(src, "LICENSE"), join(target, "LICENSE"));
  }
  return {
    publicDir,
    appType: "mpa",
    server: { host: "127.0.0.1" },
    preview: { host: "127.0.0.1" },
    plugins: [
      {
        name: "official-listings",
        configureServer(server) {
          server.middlewares.use(listings);
        },
        configurePreviewServer(server) {
          server.middlewares.use(listings);
        },
      },
    ],
  };
});
