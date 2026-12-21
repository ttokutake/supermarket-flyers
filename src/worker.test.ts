import { afterEach, expect, test, vi } from "vitest";
import { accessPlan, members } from "../infra/access/access";
import { sources } from "./official";
import { serve } from "./worker";

const env = {
  FLYERS_MODE: "live",
  ACCESS_AUD: "fixture",
  ACCESS_OWNER_EMAIL: "owner@example.invalid",
  ACCESS_PARTNER_EMAIL: "partner@example.invalid",
  FUJI_PDF: "enabled",
};
const origin = "https://flyers.invalid";
const context = (email = env.ACCESS_OWNER_EMAIL, aud = env.ACCESS_AUD) => ({
  access: { aud, getIdentity: async () => ({ email }) },
});
const files: Parameters<typeof serve>[3] = {
  "/index.html": ["text/html", "home"],
  "/assets/index.js": ["text/javascript", "app"],
  "/fuji-reader/pdf.worker.min.mjs": ["text/javascript", "reader"],
};
const post = (extra = {}) =>
  new Request(`${origin}/listing/fuji`, {
    method: "POST",
    headers: {
      Origin: origin,
      Referer: `${origin}/`,
      "Sec-Fetch-Site": "same-origin",
      "Sec-Fetch-Dest": "empty",
      "X-Flyer-View": "fuji",
      ...extra,
    },
  });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("Access は Worker 全体を指定し、同一の IdP と家族2人に限る", () => {
  const id = "0".repeat(32);
  const google = "1".repeat(32);
  const app = accessPlan(env, id, google);
  expect(app.destinations).toEqual([{ type: "worker", worker_id: id }]);
  expect(app.allowed_idps).toEqual([google]);
  expect(app.policies).toEqual([
    {
      name: "Household",
      precedence: 1,
      decision: "allow",
      include: [env.ACCESS_OWNER_EMAIL, env.ACCESS_PARTNER_EMAIL].map(
        (email) => ({ email: { email } }),
      ),
      require: [{ login_method: { id: google } }],
      exclude: [],
    },
  ]);
  expect(() => accessPlan(env, "", google)).toThrow();
  expect(() => accessPlan(env, id, "")).toThrow();
  for (const value of [
    "",
    "*@example.invalid",
    env.ACCESS_OWNER_EMAIL.toUpperCase(),
  ])
    expect(() => members({ ...env, ACCESS_PARTNER_EMAIL: value })).toThrow();
});

test("静的ファイル・一覧・PDF の全てで Access を先に検証する", async () => {
  vi.stubGlobal("fetch", vi.fn());
  for (const path of [
    "/",
    ...Object.keys(files),
    "/listing/yaoko",
    "/listing/yokado",
    "/listing/inageya",
    "/listing/fuji",
  ]) {
    const req = path === "/listing/fuji" ? post() : new Request(origin + path);
    req.headers.set(
      "Cf-Access-Authenticated-User-Email",
      env.ACCESS_OWNER_EMAIL,
    );
    req.headers.set("Cf-Access-Jwt-Assertion", "unverified");
    for (const ctx of [
      {},
      context("third@example.invalid"),
      context(undefined, "other"),
      {
        access: {
          aud: env.ACCESS_AUD,
          getIdentity: async () => {
            throw Error();
          },
        },
      },
    ]) {
      const r = await serve(req, env, ctx, files);
      expect(r.status).toBe(403);
      expect(r.body).toBeNull();
    }
    for (const key of [
      "ACCESS_AUD",
      "ACCESS_OWNER_EMAIL",
      "ACCESS_PARTNER_EMAIL",
    ])
      expect(
        (await serve(req, { ...env, [key]: "" }, context(), files)).status,
      ).toBe(403);
    if (!path.startsWith("/listing/"))
      for (const email of members(env)) {
        const r = await serve(req, env, context(email), files);
        expect(r.status).toBe(200);
        expect(r.headers.get("cache-control")).toBe("private, no-store");
      }
  }
  for (const req of [
    new Request(`${origin}/listing/fuji`),
    post({ Origin: "https://other.invalid" }),
    post({ "Sec-Fetch-Site": "cross-site" }),
    post({ Referer: "" }),
    post({ "X-Flyer-View": "" }),
    new Request(`${origin}/listing/fuji?url=x`, {
      method: "POST",
      headers: post().headers,
    }),
  ])
    expect((await serve(req, env, context(), files)).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
});

test("既定は認証必須のデモで、実在の配信先や本番アセットへは進めない", async () => {
  vi.stubGlobal("fetch", vi.fn());
  for (const mode of [undefined, "demo", "LIVE", ""]) {
    const config = { ...env, FLYERS_MODE: mode };
    const req = new Request(origin);
    expect((await serve(req, config, {}, files)).status).toBe(403);
    const response = await serve(req, config, context(), files);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain("デモ");
    expect(html.match(/<article>/g)).toHaveLength(5);
    expect(html).not.toMatch(
      /https?:|@|<script|<iframe|href=|src=|ヤオコー|浦和/,
    );
    for (const request of [
      post(),
      ...[
        "/?mode=live",
        "/listing/yaoko",
        "/listing/inageya",
        "/listing/yokado",
        "/assets/index.js",
        "/fuji-reader/pdf.worker.min.mjs",
      ].map(
        (path) =>
          new Request(origin + path, {
            headers: { "Sec-Fetch-Site": "same-origin" },
          }),
      ),
    ])
      expect((await serve(request, config, context(), files)).status).toBe(403);
  }
  expect(fetch).not.toHaveBeenCalled();
});

test("Worker の状態なしで掲載号と版を確認し、1時間後と更新時のみ同じ号を再取得する", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-19T12:00:00+09:00"));
  let article = 1;
  let content = "A";
  let downloads = 0;
  let checks = 0;
  let noStore = false;
  let blocked = false;
  vi.stubGlobal("fetch", async (url: string) => {
    const news = `https://urawa-corso.com/shop/item_news.jsp?id=${article}&shopid=90100&inc=0`;
    const pdf = "https://urawa-corso.com/shop/pdfimage.jsp?id=5";
    const date = '<p class="date">掲載日：2026-12-18</p>';
    const title = "富士ガーデンチラシ(12/19～12/24）";
    const html = { headers: { "content-type": "text/html" } };
    if (url === sources.fuji) {
      checks++;
      if (blocked) return new Response(null, { status: 403 });
      return new Response(
        `${date}<h4><a href="${news}">${title}</a></h4>`,
        html,
      );
    }
    if (url === news)
      return new Response(
        `<article class="shopnewsitem cat1 main item">${date}<h4>${title}</h4><a href="${pdf}">PDF</a></article>`,
        html,
      );
    if (url !== pdf) throw Error();
    downloads++;
    return new Response(`%PDF-1.4\n${content}\n%%EOF`, {
      headers: {
        "content-type": "application/pdf",
        ...(noStore ? { "cache-control": "no-store" } : {}),
      },
    });
  });
  const visit = (prev?: Response, refresh = false) =>
    serve(
      post({
        "X-Flyer-Hint": prev?.headers.get("X-Flyer-Hint") ?? "",
        "X-Flyer-Version": prev?.headers.get("X-Flyer-Version") ?? "",
        "X-Flyer-Refresh": refresh ? "1" : "0",
      }),
      env,
      context(),
      files,
    );
  const disabled = await serve(
    post(),
    { ...env, FUJI_PDF: undefined },
    context(),
    files,
  );
  expect(disabled.status).toBe(503);
  expect(disabled.headers.get("X-Flyer-Source")).toContain("pdfimage.jsp?id=5");
  expect(downloads).toBe(0);
  const first = await visit();
  expect(first.status).toBe(200);
  const original = await first.text();
  const hit = await visit(first);
  expect(hit.status).toBe(204);
  expect((await hit.arrayBuffer()).byteLength).toBe(0);
  expect([checks, downloads]).toEqual([3, 1]);
  const forced = await visit(hit, true);
  expect(forced.status).toBe(204);
  expect(downloads).toBe(2);
  vi.advanceTimersByTime(3599999);
  content = "B";
  const before = await visit(forced);
  expect(before.status).toBe(204);
  expect(downloads).toBe(2);
  vi.advanceTimersByTime(1);
  const changed = await visit(before);
  expect(downloads).toBe(3);
  expect(changed.status).toBe(200);
  const next = await changed.text();
  expect(next).toHaveLength(original.length);
  expect(next).not.toBe(original);
  article++;
  const newIssue = await visit(changed);
  expect(newIssue.status).toBe(200);
  expect(await newIssue.text()).toBe(next);
  noStore = true;
  const uncached = await visit(newIssue, true);
  expect(uncached.status).toBe(200);
  expect(uncached.headers.has("X-Flyer-Hint")).toBe(false);
  expect(uncached.headers.has("X-Flyer-Version")).toBe(false);
  blocked = true;
  expect((await visit(newIssue)).status).toBe(503);
  blocked = false;
  vi.advanceTimersByTime(6 * 86400000);
  expect((await visit(newIssue)).status).toBe(503);
});
