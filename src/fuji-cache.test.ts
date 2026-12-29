import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, expect, test, vi } from "vitest";
import { listings } from "../server";
import { sources } from "./official";

// Exercise the real guarded handler with a simulated Corso site and a fake clock.
async function visit(refresh = false, version: string | null = null) {
  const origin = "http://127.0.0.1:4188";
  const socket = {
    localAddress: "127.0.0.1",
    remoteAddress: "127.0.0.1",
    localPort: 4188,
  };
  const req = {
    url: "/listing/fuji",
    method: "POST",
    socket,
    headers: {
      origin,
      host: "127.0.0.1:4188",
      referer: `${origin}/`,
      "sec-fetch-site": "same-origin",
      "sec-fetch-dest": "empty",
      "x-flyer-view": "fuji",
      "x-flyer-refresh": refresh ? "1" : undefined,
      "x-flyer-version": version ?? undefined,
    },
  };
  const headers = new Headers();
  let status = 200;
  let body = "";
  const res = Object.assign(new EventEmitter(), {
    setHeader: (k: string, v: string) => headers.set(k, v),
    writeHead(code: number) {
      status = code;
      return this;
    },
    end(value?: Buffer) {
      body = value?.toString() ?? "";
      res.emit("close");
    },
  });
  await listings(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse,
    () => {
      throw Error();
    },
  );
  return {
    status,
    body,
    cache: headers.get("X-Flyer-Cache"),
    version: headers.get("X-Flyer-Version"),
    endsAt: Number(headers.get("X-Flyer-Ends-At")),
    hash: headers.get("X-Flyer-SHA256"),
    size: Number(headers.get("X-Flyer-Size")),
    modified: headers.get("X-Flyer-Last-Modified"),
  };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
test("同じURLで同サイズの差し替えも1時間後の閲覧で反映し、障害・掲載終了時には古い号を返さない", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-19T12:00:00+09:00"));
  let article = 1;
  let file = 5;
  let block = false;
  let noStore = false;
  let lists = 0;
  let papers = 0;
  let contents = "A";
  let modified: string | undefined;
  let end = 31;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const news = `https://urawa-corso.com/shop/item_news.jsp?id=${article}&shopid=90100&inc=0`;
      const pdf = `https://urawa-corso.com/shop/pdfimage.jsp?id=${file}`;
      const date = '<p class="date">掲載日：2026-12-18</p>';
      const title = `富士ガーデンチラシ(12/19～12/${end}）`;
      const html = { headers: { "content-type": "text/html" } };
      if (url === sources.fuji) {
        lists++;
        if (block) return new Response("", { status: 403 });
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
      if (url !== pdf) throw Error("unexpected source");
      papers++;
      return new Response(`%PDF-1.4\n${contents}\n%%EOF`, {
        headers: {
          "content-type": "application/pdf",
          ...(modified ? { "last-modified": modified } : {}),
          ...(noStore ? { "cache-control": "no-store" } : {}),
        },
      });
    }),
  );
  const first = await visit();
  expect(first.cache).toBe("MISS");
  expect(first.version).toMatch(/^[0-9a-f]{64}$/);
  expect(first.hash).toMatch(/^[0-9a-f]{64}$/);
  expect(first.size).toBe(Buffer.byteLength(first.body));
  expect(first.modified).toBeNull();
  expect(await visit(false, first.version)).toMatchObject({
    status: 204,
    body: "",
    cache: "HIT",
  });
  vi.advanceTimersByTime(3600000 - 1000);
  expect(await Promise.all([visit(), visit()])).toEqual([
    expect.objectContaining({ cache: "HIT", body: first.body }),
    expect.objectContaining({ cache: "HIT", body: first.body }),
  ]);
  expect([lists, papers]).toEqual([4, 1]);
  vi.advanceTimersByTime(1000);
  expect([lists, papers]).toEqual([4, 1]);
  contents = "B";
  modified = "Sat, 19 Dec 2026 03:55:00 GMT";
  const replaced = await visit(false, first.version);
  expect(replaced.status).toBe(200);
  expect(replaced.modified).toBe(modified);
  expect(replaced.hash).not.toBe(first.hash);
  expect(replaced.version).not.toBe(first.version);
  expect(replaced.cache).toBe("RECHECK");
  expect(replaced.body).toHaveLength(first.body.length);
  expect(replaced.body).not.toBe(first.body);
  expect(await visit()).toMatchObject({ cache: "HIT", body: replaced.body });
  expect(papers).toBe(2);
  vi.advanceTimersByTime(7 * 86400000);
  expect(papers).toBe(2);
  const expired = await visit();
  expect(expired.cache).toBe("MISS");
  article++;
  expect(await visit(false, expired.version)).toMatchObject({
    cache: "MISS",
    status: 200,
    body: expired.body,
  });
  file++;
  expect((await visit()).cache).toBe("MISS");
  end = 30;
  const changed = await visit();
  expect(changed.cache).toBe("MISS");
  expect(await visit(true, changed.version)).toMatchObject({
    cache: "REFRESH",
    status: 204,
    body: "",
  });
  contents = "C";
  const fresh = await visit(true, changed.version);
  expect(fresh.status).toBe(200);
  expect(fresh.body).not.toBe(changed.body);
  block = true;
  expect(await visit(false, fresh.version)).toMatchObject({
    status: 503,
    body: "",
  });
  block = false;
  noStore = true;
  expect(await visit(false, fresh.version)).toMatchObject({
    cache: "BYPASS",
    endsAt: Date.parse("2026-12-31T00:00:00+09:00"),
    status: 200,
    version: null,
  });
  expect((await visit()).cache).toBe("BYPASS");
  noStore = false;
  const current = await visit();
  expect(current.cache).toBe("MISS");
  vi.advanceTimersByTime(4.5 * 86400000);
  expect(await visit(false, current.version)).toMatchObject({
    status: 503,
    body: "",
  });
});
