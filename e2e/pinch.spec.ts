import { expect, test } from "@playwright/test";

test.use({
  hasTouch: true,
  isMobile: true,
  viewport: { width: 390, height: 844 },
});

test("2本指で紙面だけを拡大・縮小し、1本指でスクロールできる", async ({
  page,
}) => {
  await page.setContent("<h1>Sample</h1>");
  const pdf = await page.pdf();
  const images = {
    yokado:
      "https://content.hatobase.jp/flyer_details/1/main_image_sample.progressive.jpeg",
    yaoko: "https://yap-pd.yaoko-net.com/assets/flyer/10/flyer_H_0_1.jpg",
  };
  for (const [id, url] of Object.entries(images)) {
    await page.route(`**/listing/${id}`, (r) =>
      r.fulfill({ json: { images: [url], period: "1/1" } }),
    );
    await page.route(url, (r) =>
      r.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"/>',
      }),
    );
  }
  await page.route("**/listing/fuji", (r) =>
    r.fulfill({
      contentType: "application/pdf",
      body: pdf,
      headers: {
        "X-Flyer-Ends-At": String(Date.now() + 86400000),
        "X-Flyer-Source": "https://urawa-corso.com/shop/pdfimage.jsp?id=1",
      },
    }),
  );
  const session = await page.context().newCDPSession(page);
  async function gesture(points: [number, number][][]) {
    for (const [i, step] of points.entries()) {
      await session.send("Input.dispatchTouchEvent", {
        type: i === 0 ? "touchStart" : "touchMove",
        touchPoints: step.map(([x, y], id) => ({ x, y, id })),
      });
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }

  await page.goto("/");
  const paper = page.locator("#view section");
  const fit = page.locator("#fit");
  const tabs = page.getByRole("tablist");
  const initial = await tabs.boundingBox();
  for (const id of ["yokado", "yaoko", "fuji"]) {
    await page.locator(`#${id}`).tap();
    await expect(page.locator("#view img, #view canvas")).toBeVisible();
    await expect(fit).toBeVisible();
    await expect(fit).toHaveText("100%");
    const { left, top } = await paper.evaluate((el) => {
      const { left, top } = el.getBoundingClientRect();
      return { left, top };
    });
    const pinch = (steps: number[]) =>
      gesture(
        steps.map((d) => [
          [left + 130 - d, top + 100],
          [left + 130 + d, top + 100],
        ]),
      );
    await pinch([40, 50, 65, 80]);
    await expect(fit).toHaveText("200%");
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
    expect(await tabs.boundingBox()).toEqual(initial);
    const offset = () => paper.evaluate((el) => el.scrollLeft);
    expect(Math.abs((await offset()) - 130)).toBeLessThan(2);
    await gesture(
      [0, 10, 30, 55, 80].map((d) => [[left + 200 - d, top + 125]]),
    );
    await expect.poll(offset).toBeGreaterThan(150);
    await pinch([80, 65, 50, 35]);
    await expect(fit).toHaveText("100%");
    await expect(page.locator("#smaller")).toBeDisabled();
    await pinch([20, 40, 70, 100]);
    await expect(fit).toHaveText("400%");
    await expect(page.locator("#bigger")).toBeDisabled();
  }
  await page.reload();
  await expect(page.locator("#fuji")).toHaveAttribute("aria-selected", "true");
  await expect(fit).toBeVisible();
  await expect(fit).toHaveText("100%");
});
