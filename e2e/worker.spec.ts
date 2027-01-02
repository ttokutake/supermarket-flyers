import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { sources } from "../src/official.ts";

const origin = "https://flyers.invalid";
const article =
  "https://urawa-corso.com/shop/item_news.jsp?id=1&shopid=90100&inc=0";
const pdf = "https://urawa-corso.com/shop/pdfimage.jsp?id=1";
const clock = new Date("2026-12-24T10:00:00+09:00");
const anonymous = "https://anonymous.invalid";
const post = {
  method: "POST",
  headers: {
    "Content-Length": "0",
    Origin: anonymous,
    Referer: `${anonymous}/`,
    "Sec-Fetch-Site": "same-origin",
    "Sec-Fetch-Dest": "empty",
    "X-Flyer-View": "fuji",
  },
};

test("配信する Worker で認証、PDF描画、再利用、掲載期限を確認する", async ({
  page,
}) => {
  const cli = process.env.WRANGLER_PACKAGE;
  test.skip(
    !cli && !process.env.CI,
    "配信用の検証手順は docs/design.md を参照",
  );
  if (!cli || !process.env.RUNNER_TEMP)
    throw Error("Missing Worker test tools");
  const {
    Miniflare,
    convertV4MiniflareOptions,
    Response: Reply,
  } = createRequire(cli)("miniflare");
  const dir = join(process.env.RUNNER_TEMP, "release");
  const contents = readFileSync(join(dir, "index.js"), "utf8");
  const config = JSON.parse(readFileSync(join(dir, "wrangler.jsonc"), "utf8"));
  const digest = createHash("sha256").update(contents).digest("hex");
  console.log("workerd SHA-256", digest);

  await page.setContent(
    "<style>body{background:red;print-color-adjust:exact}</style>",
  );
  const paper = await page.pdf({
    width: "3in",
    height: "2in",
    printBackground: true,
  });
  const preview = article.replace("id=1&", "id=2&");
  const future = "富士ガーデンチラシ(12/29～12/31）";
  let expired = false;
  const requests: string[] = [];
  const outboundService = async (req: Request) => {
    requests.push(req.url);
    if (
      req.headers.get("User-Agent") !== "Supermarket-Flyers/1.0" ||
      req.headers.get("Accept-Language") !== "ja" ||
      req.headers.has("Cookie") ||
      req.headers.has("Authorization")
    )
      return new Reply(null, { status: 403 });
    const date = '<p class="date">掲載日：2026-12-18</p>';
    const title = expired
      ? "富士ガーデンチラシ(12/19～12/23）"
      : "富士ガーデンチラシ(12/19～12/24）";
    const html = { headers: { "Content-Type": "text/html" } };
    const next = expired
      ? ""
      : `${date}<h4><a href="${preview}">${future}</a></h4>`;
    if (req.url === sources.fuji)
      return new Reply(
        `${next}${date}<h4><a href="${article}">${title}</a></h4>`,
        html,
      );
    if (req.url === article || req.url === preview)
      return new Reply(
        `<article class="shopnewsitem cat1 main item">${date}<h4>${req.url === article ? title : future}</h4><a href="${pdf}">PDF</a></article>`,
        html,
      );
    if (req.url === pdf)
      return new Reply(paper, {
        headers: { "Content-Type": "application/pdf" },
      });
    return new Reply(null, { status: 404 });
  };
  const bundle = { type: "ESModule", path: "index.js", contents };
  const worker = {
    compatibilityDate: config.compatibility_date,
    outboundService,
  };
  // テスト用の時計と模擬の Access コンテキストを渡すのは、メモリ上のこのエントリだけ。
  // もう一方のインスタンスでは、元のエントリをそのまま未認証で実行する。
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      host: "127.0.0.1",
      cf: false,
      workers: [
        {
          ...worker,
          name: "viewer",
          modules: [
            {
              type: "ESModule",
              path: "fixture.js",
              contents: `
        import worker from "./index.js";
        globalThis.Date = class extends Date {
          static now() { return ${clock.getTime()} }
          constructor(...args) { super(...(args.length ? args : [Date.now()])) }
        };
        export default {fetch(req) {
          if (req.method === "POST" && !req.body) throw Error("Expected an empty workerd stream");
          return worker.fetch(req, {}, {access:{}});
        }};`,
            },
            bundle,
          ],
        },
        {
          ...worker,
          name: "anonymous",
          routes: ["anonymous.invalid/*"],
          modules: [bundle],
        },
      ],
    }),
  );
  try {
    const assets = [
      ...readdirSync("dist/assets").map((name) => `/assets/${name}`),
      "/fuji-reader/pdf.min.mjs",
      "/fuji-reader/pdf.worker.min.mjs",
    ];
    for (const path of assets) {
      const file = await mf.dispatchFetch(origin + path);
      const hash = createHash("sha256")
        .update(Buffer.from(await file.arrayBuffer()))
        .digest("hex");
      const tag = `W/"${hash}"`;
      expect(file.status).toBe(200);
      expect(file.headers.get("etag")).toBe(tag);
      const hit = await mf.dispatchFetch(origin + path, {
        headers: { "If-None-Match": tag },
      });
      expect(hit.status).toBe(304);
      expect(hit.headers.get("cache-control")).toBe(
        "private, no-cache, must-revalidate",
      );
      expect(await hit.text()).toBe("");
    }
    for (const path of [
      "/",
      "/index.html",
      "/manifest.webmanifest",
      "/apple-touch-icon.png",
      "/icon-192.png",
      "/icon-512.png",
      "/icon-maskable-512.png",
      ...assets,
      "/listing/fuji",
    ]) {
      const denied = await mf.dispatchFetch(
        anonymous + path,
        path === "/listing/fuji" ? post : {},
      );
      expect(denied.status).toBe(403);
      expect(denied.headers.get("cache-control")).toBe("private, no-store");
      expect(await denied.text()).toBe("");
    }
    expect(requests).toEqual([]);
    const manifest = await mf.dispatchFetch(`${origin}/manifest.webmanifest`);
    expect(manifest.headers.get("content-type")).toBe(
      "application/manifest+json",
    );
    expect(manifest.headers.get("cache-control")).toBe("private, no-store");
    expect(await manifest.json()).toMatchObject({
      id: "/",
      start_url: "/",
      scope: "/",
      display: "standalone",
      icons: [
        { src: "/icon-192.png", sizes: "192x192" },
        { src: "/icon-512.png", sizes: "512x512" },
        {
          src: "/icon-maskable-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ],
    });
    for (const [name, size] of [
      ["apple-touch-icon", 180],
      ["icon-192", 192],
      ["icon-512", 512],
      ["icon-maskable-512", 512],
    ] as const) {
      const icon = await mf.dispatchFetch(`${origin}/${name}.png`);
      expect(icon.status).toBe(200);
      expect(icon.headers.get("content-type")).toBe("image/png");
      expect(icon.headers.get("cache-control")).toBe("private, no-store");
      const png = Buffer.from(await icon.arrayBuffer());
      expect(png.equals(readFileSync(`src/pwa/${name}.png`))).toBe(true);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([
        size,
        size,
      ]);
      if (name === "icon-maskable-512") {
        // 四隅まで不透明で、背景以外の絵柄は直径80%の安全円に収まる。
        const radius = await page.evaluate(
          async (src) => {
            const img = new Image();
            img.src = src;
            await img.decode();
            const n = img.naturalWidth;
            const ctx = new OffscreenCanvas(n, n).getContext("2d");
            if (!ctx) throw Error("描画できません");
            ctx.drawImage(img, 0, 0);
            const { data } = ctx.getImageData(0, 0, n, n);
            const pixels = new Uint32Array(data.buffer);
            let max = 0;
            for (let i = 0; i < pixels.length; i++) {
              if (data[i * 4 + 3] !== 255) throw Error("透明な画素があります");
              if (pixels[i] === pixels[0]) continue;
              const x = (i % n) + 0.5 - n / 2;
              const y = Math.floor(i / n) + 0.5 - n / 2;
              max = Math.max(max, Math.hypot(x, y));
            }
            return max;
          },
          `data:image/png;base64,${png.toString("base64")}`,
        );
        expect(radius).toBeGreaterThan(0);
        expect(radius).toBeLessThanOrEqual(size * 0.4);
      }
    }
    await page.clock.setFixedTime(clock);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      // リクエストを捕捉する時点では、Chromium はまだ Fetch Metadata と Content-Length を付けていない。
      if (url.pathname === "/listing/fuji")
        expect(request.postDataBuffer()?.length ?? 0).toBe(0);
      const result = await mf.dispatchFetch(
        url.href,
        url.pathname === "/listing/fuji"
          ? {
              method: request.method(),
              headers: {
                ...(await request.allHeaders()),
                "sec-fetch-site": "same-origin",
                "sec-fetch-dest": "empty",
                "content-length": "0",
              },
            }
          : {},
      );
      await route.fulfill({
        status: result.status,
        headers: Object.fromEntries(result.headers),
        body: Buffer.from(await result.arrayBuffer()),
      });
    });
    const canvas = page.locator("#view canvas");
    const select = page.getByLabel("チラシの期間");
    await page.goto(`${origin}/#fuji`);
    await expect(canvas).toBeVisible();
    await expect(select).toHaveValue(encodeURIComponent("12/19〜12/24"));
    for (const status of [200, 204, 503]) {
      expired = status === 503;
      const pending = page.waitForResponse(`${origin}/listing/fuji`);
      if (status === 200) await select.selectOption({ label: "12/29〜12/31" });
      else await page.locator("#refresh").click();
      const res = await pending;
      expect(res.status()).toBe(status);
      if (expired) {
        expect(res.headers()["x-flyer-source"]).toBeUndefined();
        await expect(page.locator("#go")).toHaveAttribute("href", sources.fuji);
        await expect(canvas).toHaveCount(0);
      } else {
        await expect(select).toHaveValue(encodeURIComponent("12/29〜12/31"));
        expect(res.headers()["x-flyer-source"]).toBe(pdf);
        await expect(canvas).toBeVisible();
        expect(
          await canvas.evaluate((c: HTMLCanvasElement) =>
            Array.from(
              c.getContext("2d")?.getImageData(c.width / 2, c.height / 2, 1, 1)
                .data ?? [],
            ),
          ),
        ).toEqual([255, 0, 0, 255]);
      }
    }
    expect(requests).toEqual([
      sources.fuji,
      article,
      pdf,
      sources.fuji,
      preview,
      pdf,
      sources.fuji,
      preview,
      pdf,
      sources.fuji,
    ]);
    writeFileSync(
      join(process.env.RUNNER_TEMP, "tested.sha256"),
      `${digest}\n`,
    );
  } finally {
    await page.unrouteAll({ behavior: "wait" });
    await mf.dispose();
  }
});
