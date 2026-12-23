import { afterEach, expect, test, vi } from "vitest";
import { readPaper, reuseUntil } from "./fuji-pdf";

const source = "https://urawa-corso.com/shop/pdfimage.jsp?id=123";
const signal = new AbortController().signal;
const header = { "content-type": "application/pdf;charset=utf-8" };
const sample = "%PDF-1.4\n%%EOF";
afterEach(() => {
  vi.unstubAllGlobals();
});

test("公式PDFの配信先と形式を限定し、認証や転送を使わない", async () => {
  const get = vi.fn(async () => new Response(sample, { headers: header }));
  vi.stubGlobal("fetch", get);
  for (const url of [
    `${source}&x=1`,
    `${source}#test`,
    source.replace("https:", "http:"),
    source.replace("urawa-corso.com", "example.invalid"),
    source.replace("pdfimage", "preview"),
    source.replace("123", "../1"),
  ]) {
    await expect(readPaper(url, signal)).rejects.toThrow();
  }
  expect(get).not.toHaveBeenCalled();
  expect((await readPaper(source, signal)).bytes.toString()).toBe(sample);
  expect(get).toHaveBeenCalledWith(source, {
    headers: {
      Accept: "application/pdf",
      "User-Agent": "Supermarket-Flyers/1.0",
      "Accept-Language": "ja",
    },
    signal,
    cache: "no-store",
    credentials: "omit",
    redirect: "manual",
  });
});
test("再利用は最長7日、配信元の指定を優先", () => {
  const now = Date.parse("2026-12-21T12:00:00+09:00");
  expect(reuseUntil(new Headers(), now)).toBe(now + 7 * 86400000);
  for (const [name, value] of [
    ["Cache-Control", "no-store"],
    ["Cache-Control", "no-cache"],
    ["Cache-Control", "max-age=5"],
    ["Expires", "0"],
    ["Pragma", "no-cache"],
    ["Vary", "*"],
  ]) {
    expect(reuseUntil(new Headers({ [name]: value }), now)).toBe(0);
  }
});
test("拒否・転送・偽のPDF・途中で切れた号・上限超過は渡さない", async () => {
  for (const response of [
    ...[301, 302, 401, 403, 500].map(
      (status) => new Response(sample, { status, headers: header }),
    ),
    new Response(sample, { headers: { "content-type": "text/html" } }),
    new Response("<html>error</html>%%EOF", { headers: header }),
    new Response("%PDF-1.4\n", { headers: header }),
    new Response(sample, {
      headers: { ...header, "content-length": "20000000" },
    }),
    new Response(new Uint8Array(12 * 1024 * 1024 + 1), { headers: header }),
  ]) {
    const get = vi.fn(async () => response);
    vi.stubGlobal("fetch", get);
    await expect(readPaper(source, signal)).rejects.toThrow();
    expect(get).toHaveBeenCalledTimes(1);
  }
});
