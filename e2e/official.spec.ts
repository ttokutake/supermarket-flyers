import { expect, test } from "@playwright/test";
import { gardenPrint, sources } from "../src/official";
import { stores } from "../src/stores";

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [1440, 900],
]) {
  test(`${width}px 公式表示、更新、失敗時の導線`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime(new Date("2026-12-21T00:00:00+09:00"));
    const outside: string[] = [];
    let broken = false;
    let refresh = 0;
    let yaokoLoads = 0;
    const yaokoBase = "https://yap-pd.yaoko-net.com/assets/flyer/10/";
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url === `${baseURL}listing/yaoko`) {
        yaokoLoads++;
        return route.fulfill({
          json: {
            period: "12/17〜12/31",
            images: [
              `${yaokoBase}flyer_H_0_1.jpg`,
              `${yaokoBase}flyer_H_1_1.jpg`,
            ],
          },
        });
      }
      if (url === `${baseURL}listing/yokado`) {
        refresh++;
        return route.fulfill({
          json: {
            period: "1/1〜1/3",
            images: [
              `https://content.hatobase.jp/flyer_details/${refresh}/main_image_sample.progressive.jpeg`,
            ],
          },
        });
      }
      if (
        url === `${baseURL}listing/inageya` ||
        url === `${baseURL}listing/fuji`
      )
        return route.fulfill({ status: 503, json: {} });
      if (url.startsWith(String(baseURL))) return route.continue();
      outside.push(url);
      if (url === gardenPrint)
        return route.fulfill({
          contentType: "text/html",
          body: "<p>Sample</p>",
        });
      if (
        url.startsWith(yaokoBase) ||
        (url.startsWith("https://content.hatobase.jp/") && !broken)
      )
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1300"><rect width="100%" height="100%" fill="navy"/></svg>',
        });
      return route.abort();
    });
    await page.goto("/#yaoko");
    await expect(page.getByRole("tab")).toHaveText([
      "ヨーカドー",
      "ザ・ガーデン",
      "富士ガーデン",
      "ヤオコー",
      "いなげや",
    ]);
    await expect(page.locator("#yaoko")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.locator("#controls")).toBeVisible();
    await expect(page.locator("#view iframe")).toHaveCount(0);
    await expect(page.locator("#origin")).toContainText("12/17〜12/31");
    expect(outside).toEqual([`${yaokoBase}flyer_H_0_1.jpg`]);
    await page.locator("#next").click();
    await expect(page.locator("#position")).toHaveText("裏面");
    await expect(page.locator("#view img")).toHaveAttribute(
      "src",
      `${yaokoBase}flyer_H_1_1.jpg`,
    );
    await page.locator("#bigger").click();
    await expect(page.locator("#fit")).toHaveText("150%");
    await page.locator("#previous").click();
    await expect(page.locator("#position")).toHaveText("表面");
    await page.locator("#refresh").click();
    await expect.poll(() => yaokoLoads).toBe(2);
    for (const store of stores) {
      await page.locator(`#${store.id}`).click();
      await expect(page.locator("#official")).toHaveAttribute(
        "href",
        sources[store.id],
      );
      await expect(page.locator("#official")).toBeInViewport();
      if (store.id === "garden") {
        await expect(page.locator("#themes a")).toHaveCount(2);
        await expect(page.locator("#view iframe")).toHaveAttribute(
          "src",
          gardenPrint,
        );
        await expect(page.locator("#official")).toHaveAccessibleName(
          "公式で開く",
        );
        await expect(
          page.locator("#shop a:visible:not(#themes a)"),
        ).toHaveCount(1);
        expect(
          await page
            .locator("#view iframe.printed")
            .evaluate((e) =>
              Math.abs(
                e.getBoundingClientRect().width -
                  (e.parentElement?.clientWidth ?? 0),
              ),
            ),
        ).toBeLessThan(1);
        await expect(page.locator("#themes a").first()).toHaveAttribute(
          "href",
          "https://www.mirainochirashi.net/shellgarden/theme/74?sid=264528",
        );
      } else {
        await expect(page.locator("#themes")).toBeHidden();
      }
      if (store.id === "yokado") {
        await expect(page.locator("#controls")).toBeVisible();
        await page.locator("#bigger").click();
        await expect(page.locator("#fit")).toHaveText("150%");
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
        broken = true;
        await page.locator("#refresh").click();
        await expect(page.locator("#reason")).toHaveText(
          "紙面を表示できませんでした。",
        );
        expect(refresh).toBe(2);
      }
      if (store.id === "inageya") {
        await expect(page.locator("#reason")).toHaveText(
          "掲載中のチラシを確認できませんでした。",
        );
      }
      if (store.id !== "yaoko" && store.id !== "garden") {
        await expect(page.locator("#go")).toHaveAttribute(
          "href",
          sources[store.id],
        );
        await expect(page.locator("#go")).toBeVisible();
        await expect(page.locator("#view img, #view iframe")).toHaveCount(0);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    }
    expect(
      outside.every(
        (url) =>
          url.startsWith(yaokoBase) ||
          url === gardenPrint ||
          url.startsWith("https://content.hatobase.jp/"),
      ),
    ).toBe(true);
    await page.locator("#inageya").press("Home");
    for (const [prev, next] of [
      ["yokado", "garden"],
      ["garden", "fuji"],
      ["fuji", "yaoko"],
      ["yaoko", "inageya"],
      ["inageya", "yokado"],
      ["yokado", "garden"],
    ]) {
      await page.locator(`#${prev}`).press("ArrowRight");
      await expect(page.locator(`#${next}`)).toBeFocused();
    }
    await expect(page.locator("#garden")).toBeFocused();
    await expect(page.locator("#view iframe")).toHaveAttribute(
      "src",
      gardenPrint,
    );
    await page.reload();
    await expect(page.locator("#garden")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.clock.setFixedTime(new Date("2027-01-03T00:00:00+09:00"));
    await page.locator("#refresh").click();
    await expect(page.locator("#themes a")).toHaveCount(0);
    await expect(page.locator("#view iframe")).toHaveAttribute(
      "src",
      gardenPrint,
    );
    expect(outside).not.toContain(sources.garden);
  });
}
test("画像の再訪は認証後だけ再利用し、更新・期限・認証失敗時は古い号を出さない", async ({
  page,
  baseURL,
}) => {
  let now = Date.parse("2026-12-21T12:00:00+09:00");
  await page.clock.setFixedTime(now);
  let loads = 0;
  let checks = 0;
  let denied = false;
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = request.url();
    if (url === baseURL && request.method() === "HEAD") {
      checks++;
      if (denied) return route.fulfill({ status: 403 });
      if (checks === 2) {
        now += 30000;
        await page.clock.setFixedTime(now);
      }
      return route.fulfill({ status: 200 });
    }
    if (url === `${baseURL}listing/yaoko`)
      return route.fulfill({
        json: {
          period: "12/21〜12/24",
          reuseUntil: now + 30000,
          images: [
            `https://yap-pd.yaoko-net.com/assets/flyer/${++loads}/flyer_a.jpg`,
          ],
        },
      });
    if (url === `${baseURL}listing/yokado`)
      return route.fulfill({ status: 503 });
    if (url.startsWith("https://yap-pd.yaoko-net.com/"))
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"/>',
      });
    return url.startsWith(String(baseURL)) ? route.continue() : route.abort();
  });
  const back = async () => {
    await page.locator("#yokado").click();
    await page.locator("#yaoko").click();
  };
  const image = page.locator("#view img");
  await page.goto("/#yaoko");
  await expect(image).toBeVisible();
  await back();
  await expect(image).toHaveAttribute("src", /flyer\/1\//);
  expect([checks, loads]).toEqual([1, 1]);
  await page.locator("#refresh").click();
  await expect(image).toHaveAttribute("src", /flyer\/2\//);
  await back();
  await expect(image).toHaveAttribute("src", /flyer\/3\//);
  denied = true;
  await back();
  await expect(page.locator("#go")).toBeVisible();
  await expect(image).toHaveCount(0);
  expect([checks, loads]).toEqual([3, 3]);
});

test("ザ・ガーデンは印刷版の読み込みが遅い時だけ直接リンクを追加する", async ({
  page,
}) => {
  await page.clock.install();
  let finish = () => {};
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route(gardenPrint, async (route) => {
    await pending;
    await route.fulfill({ contentType: "text/html", body: "<p>Sample</p>" });
  });
  await page.goto("/#garden", { waitUntil: "domcontentloaded" });
  const fallback = page.getByRole("link", { name: "印刷版を直接開く" });
  try {
    await expect(page.locator("#view iframe")).toHaveAttribute(
      "src",
      gardenPrint,
    );
    const status = page.getByRole("status");
    const spinner = status.locator('.spinner[aria-hidden="true"]');
    await expect(status).toHaveText("公式チラシを読み込んでいます…");
    await expect(spinner).toBeVisible();
    await expect(spinner).toHaveCSS("animation-name", "spin");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(spinner).toHaveCSS("animation-name", "none");
    await expect(spinner).toBeVisible();
    await expect(fallback).toHaveCount(0);
    await page.clock.fastForward(11000);
    await expect(spinner).toHaveCount(0);
    await expect(fallback).toHaveAttribute("href", gardenPrint);
    await expect(page.locator("#official")).toHaveAttribute(
      "href",
      sources.garden,
    );
  } finally {
    finish();
  }
  await expect(fallback).toHaveCount(0);
});
test("富士は毎回掲載号を照合し、更新ボタンの時だけ再取得を指定する", async ({
  page,
}) => {
  await page.setContent("<h1>Sample</h1>");
  const sample = await page.pdf();
  let workers = 0;
  page.on("worker", () => workers++);
  const version = "a".repeat(64);
  const now = Date.parse("2026-12-21T10:00:00+09:00");
  await page.clock.setFixedTime(now);
  let requests = 0;
  await page.route("**/listing/inageya", (r) => r.fulfill({ status: 503 }));
  await page.route("**/listing/fuji", (r) => {
    requests++;
    expect(r.request().headers()["x-flyer-version"]).toBe(
      requests === 2 || requests === 3 ? version : undefined,
    );
    expect(r.request().headers()["x-flyer-refresh"]).toBe(
      requests === 3 ? "1" : undefined,
    );
    return r.fulfill({
      status: requests === 2 ? 204 : requests === 3 ? 503 : 200,
      contentType: "application/pdf",
      body: requests === 3 || requests === 2 ? "" : sample,
      headers: {
        "X-Flyer-Source": "https://urawa-corso.com/shop/pdfimage.jsp?id=1",
        "X-Flyer-Ends-At": String(Date.parse("2026-12-22T00:00:00+09:00")),
        "X-Flyer-Period": "12/21",
        "X-Flyer-Version": version,
        "X-Flyer-Size": String(sample.length),
        "X-Flyer-Reuse-Until": String(now + 60000),
      },
    });
  });
  const back = async () => {
    await page.locator("#inageya").click();
    await page.locator("#fuji").click();
    await expect(page.locator("#view canvas")).toBeVisible();
  };
  await page.goto("/#fuji");
  await expect(page.locator("#view canvas")).toBeVisible();
  expect(requests).toBe(1);
  const first = await page.locator("#view canvas").elementHandle();
  await back();
  expect(await first.evaluate((canvas) => canvas.isConnected)).toBe(true);
  expect(requests).toBe(2);
  expect(workers).toBe(1);
  await page.locator("#refresh").click();
  await expect(page.locator("#go")).toBeVisible();
  expect(requests).toBe(3);
  expect(
    await first.evaluate((canvas) => (canvas as HTMLCanvasElement).width),
  ).toBe(0);
  await back();
  expect(requests).toBe(4);
  await page.clock.setFixedTime(now + 61000);
  await back();
  expect(requests).toBe(5);
});
test("富士は掲載終了時に通信せず紙面を閉じ、更新で予告号を表示する", async ({
  page,
}) => {
  const midnight = Date.parse("2027-01-01T00:00:00+09:00");
  await page.setContent("<h1>Sample</h1>");
  const pdf = await page.pdf();
  await page.clock.install({ time: midnight - 60000 });
  let requests = 0;
  await page.route("**/listing/fuji", (route) => {
    requests++;
    // 再利用を指示するヘッダーは付けない。遅れて届いた応答で古い号を再表示しない。
    const next = requests === 3;
    return route.fulfill({
      contentType: "application/pdf",
      body: pdf,
      headers: {
        "X-Flyer-Source": `https://urawa-corso.com/shop/pdfimage.jsp?id=${next ? 2 : 1}`,
        "X-Flyer-Period": encodeURIComponent(
          next ? "1/2〜1/4" : "12/29〜12/31",
        ),
        "X-Flyer-Ends-At": String(next ? midnight + 4 * 86400000 : midnight),
      },
    });
  });
  await page.goto("/#fuji");
  const canvas = page.locator("#view canvas");
  await expect(canvas).toBeVisible();
  await page.clock.pauseAt(midnight - 2000);
  await expect(canvas).toBeVisible();
  await page.clock.fastForward(2000);
  await expect(canvas).toHaveCount(0);
  await expect(page.locator("#controls")).toBeHidden();
  await expect(page.locator("#go")).toHaveAttribute("href", sources.fuji);
  await expect(page.locator("#official")).toHaveAttribute("href", sources.fuji);
  expect(requests).toBe(1);
  await page.clock.resume();
  await page.locator("#refresh").click();
  await expect(page.locator("#go")).toBeVisible();
  await expect(canvas).toHaveCount(0);
  await page.locator("#refresh").click();
  await expect(canvas).toBeVisible();
  await expect(page.locator("#origin")).toContainText("1/2〜1/4");
  expect(requests).toBe(3);
});

test("メタデータの取得先は固定", async ({ request, baseURL }) => {
  for (const path of [
    "listing/yokado?url=https://example.invalid",
    "listing/unknown",
    "listing/inageya/extra",
    "listing/fuji",
    "listing/fuji?url=https://example.invalid",
  ]) {
    const response = await request.get(String(baseURL) + path, {
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(response.status()).toBe(403);
  }
});

test("コルソの取得失敗とアプリの拒否を区別し、公式の新着を案内する", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [code, reason] of [
    ["shop-403", "店舗ページを取得できませんでした（403）"],
    ["news-503", "チラシ記事を取得できませんでした（503）"],
    ["ended", "コルソでこのチラシの公開が終了しました。"],
    ["", "アプリからのリクエストが拒否されました（403）"],
  ]) {
    await page.route(
      "**/listing/fuji",
      (route) =>
        route.fulfill({
          status: code ? 503 : 403,
          headers: code ? { "X-Flyer-Error": code } : {},
        }),
      { times: 1 },
    );
    if (page.url().endsWith("/#fuji")) await page.locator("#refresh").click();
    else await page.goto("/#fuji");
    await expect(page.locator("#reason")).toContainText(reason);
    await expect(page.locator("#go")).toHaveAttribute("href", sources.fuji);
  }
});

test("公式PDFを取得できない時は同じ号を直接開ける", async ({
  page,
  request,
  baseURL,
}) => {
  const url = "https://urawa-corso.com/shop/pdfimage.jsp?id=1";
  for (const route of ["listing/fuji", "listing/fuji?id=1"]) {
    const r = await request.post(String(baseURL) + route);
    expect(r.status()).toBe(403);
  }
  await page.route("**/listing/fuji", (r) =>
    r.fulfill({
      status: 503,
      headers: {
        "X-Flyer-Error": "pdf-403",
        "X-Flyer-Ends-At": String(Date.now() + 86400000),
        "X-Flyer-Source": url,
        "X-Flyer-Period": encodeURIComponent("1/1〜1/2"),
      },
    }),
  );
  await page.goto("/#fuji");
  await expect(page.locator("#go")).toBeVisible();
  await expect(page.locator("#go")).toHaveAttribute("href", url);
  await expect(page.locator("#reason")).toContainText(
    "公式PDFを取得できませんでした（403）",
  );
  await expect(page.locator("#view canvas")).toHaveCount(0);
});

test("ビルド済み Worker は Access 認証後に公式の店舗画面を配信する", async ({
  page,
}) => {
  const origin = "https://flyers.invalid";
  const { default: worker } = await import(
    new URL("../.worker/index.mjs", import.meta.url).href
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === `/listing/${stores[0].id}`)
      return route.fulfill({ status: 503 });
    if (url.pathname !== "/" && !url.pathname.startsWith("/assets/"))
      return route.abort();
    const request = new Request(url);
    const denied: Response = await worker.fetch(request, {}, {});
    expect(denied.status).toBe(403);
    const response: Response = await worker.fetch(request, {}, { access: {} });
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  });
  await page.goto(origin);
  await expect(page.getByRole("tab")).toHaveText(
    stores.map((store) => store.tab),
  );
  await expect(page.getByRole("tab").first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const firstSource = sources[stores[0].id];
  await expect(page.locator("#official")).toHaveAttribute("href", firstSource);
  await expect(page.locator("#go")).toBeVisible();
  await expect(page.locator("#go")).toHaveAttribute("href", firstSource);
});

test("ホーム画面からの復帰時に認証が切れていたらページを開き直す", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    const query = window.matchMedia.bind(window);
    window.matchMedia = (media) =>
      query(media === "(display-mode: standalone)" ? "all" : media);
  });
  let expired = false;
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.url() === baseURL && expired) {
      if (request.method() === "HEAD")
        return route.fulfill({
          status: 302,
          headers: { location: "https://login.invalid/" },
        });
      return route.fulfill({
        contentType: "text/html",
        body: "<h1>Login</h1>",
      });
    }
    if (
      request.url().includes("/listing/") ||
      !request.url().startsWith(String(baseURL))
    )
      return route.abort();
    return route.continue();
  });
  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "crossorigin",
    "use-credentials",
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    /apple-touch-icon\.png$/,
  );
  await expect(page.getByRole("tab").first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const resume = () =>
    page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  const check = page.waitForResponse((r) => r.request().method() === "HEAD");
  await resume();
  expect((await check).status()).toBe(200);
  expired = true;
  await resume();
  await expect(page.getByRole("heading", { name: "Login" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
});

test("同じタブでは再取得せず、URL変更とキーボード移動で選択と表示を揃える", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/listing/*", (route) => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 503 });
  });
  await page.goto("/");
  await expect(page.locator("#go")).toBeVisible();
  await page.locator("#yokado").click();
  await page.evaluate(() => {
    location.hash = "inageya";
  });
  await expect(page.locator("#go")).toHaveAttribute("href", sources.inageya);
  await expect(page.locator("#inageya")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.locator("#inageya").press("ArrowRight");
  await expect(page.locator("#yokado")).toBeFocused();
  await expect(page).toHaveURL(/#yokado$/);
  await expect(page.locator("#go")).toHaveAttribute("href", sources.yokado);
  expect(requests).toEqual([
    "/listing/yokado",
    "/listing/inageya",
    "/listing/yokado",
  ]);
});
