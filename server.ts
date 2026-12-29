import type { IncomingMessage, ServerResponse } from "node:http";
import { fujiIssue, paperVersion, readListing } from "./src/delivery.ts";
import { readPaper } from "./src/fuji-pdf.ts";

// One verified Corso issue per local process. Metadata is never cached.
const recheckInterval = 60 * 60 * 1000;
type Paper = Awaited<ReturnType<typeof readPaper>>;
let recent: (Paper & { key: string; recheckAt: number }) | undefined;
let expiry: NodeJS.Timeout | undefined;
let fujiQueue = Promise.resolve();
function clearFuji() {
  clearTimeout(expiry);
  recent = undefined;
}
async function serveFuji(
  res: ServerResponse,
  signal: AbortSignal,
  refresh: boolean,
  clientVersion: string | undefined,
  selected: string | undefined,
) {
  signal.throwIfAborted();
  if (refresh) clearFuji();
  const { pdf, key, period, periods, endsAt } = await fujiIssue(
    signal,
    selected,
  );
  res.setHeader("X-Flyer-Ends-At", String(endsAt));
  res.setHeader("X-Flyer-Periods", periods);
  res.setHeader("X-Flyer-Source", pdf);
  res.setHeader("X-Flyer-Period", period);
  let paper: Paper;
  const now = Date.now();
  const sameIssue = recent?.key === key && now < recent.until;
  if (sameIssue && recent && now < recent.recheckAt) {
    paper = recent;
    res.setHeader("X-Flyer-Cache", "HIT");
  } else {
    clearFuji();
    paper = await readPaper(pdf, signal);
    signal.throwIfAborted();
    paper.until = Math.min(paper.until, endsAt);
    const until = paper.until;
    const remaining = until - Date.now();
    if (remaining > 0) {
      // Corso supplies no validator or size. Fetch on the first view after
      // one hour, even if the article and PDF URLs have stayed the same.
      recent = { key, ...paper, recheckAt: Date.now() + recheckInterval };
      expiry = setTimeout(clearFuji, remaining).unref();
    }
    res.setHeader(
      "X-Flyer-Cache",
      remaining <= 0
        ? "BYPASS"
        : refresh
          ? "REFRESH"
          : sameIssue
            ? "RECHECK"
            : "MISS",
    );
  }
  if (Date.now() >= endsAt) throw Error("Expired");
  const { bytes, sha256, lastModified, until } = paper;
  res.setHeader("X-Flyer-Size", bytes.length);
  res.setHeader("X-Flyer-SHA256", sha256);
  if (lastModified) res.setHeader("X-Flyer-Last-Modified", lastModified);
  if (until > Date.now()) {
    // Include the issue identity so identical bytes on a new issue still get a 200.
    const version = paperVersion(key, sha256);
    res.setHeader("X-Flyer-Version", version);
    res.setHeader("X-Flyer-Reuse-Until", until);
    if (clientVersion === version) {
      res.writeHead(204).end();
      return;
    }
  }
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("Content-Length", bytes.length);
  res.end(bytes);
}

export async function listings(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) {
  if (!req.url?.startsWith("/listing/")) return next();
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  const fuji = req.url === "/listing/fuji";
  const local = `http://127.0.0.1:${req.socket.localPort}`;
  if (
    (fuji
      ? req.method !== "POST" ||
        req.socket.localAddress !== "127.0.0.1" ||
        req.socket.remoteAddress !== "127.0.0.1" ||
        req.headers.origin !== local ||
        req.headers["sec-fetch-dest"] !== "empty" ||
        req.headers["x-flyer-view"] !== "fuji" ||
        req.headers["transfer-encoding"] !== undefined ||
        Number(req.headers["content-length"] ?? 0) !== 0 ||
        ![`${local}/`, `${local}/index.html`].includes(
          req.headers.referer ?? "",
        )
      : req.method !== "GET") ||
    req.headers["sec-fetch-site"] !== "same-origin" ||
    req.headers.host !== `127.0.0.1:${req.socket.localPort}` ||
    ![
      "/listing/yaoko",
      "/listing/inageya",
      "/listing/yokado",
      "/listing/fuji",
    ].includes(req.url)
  ) {
    res.writeHead(403).end("{}");
    return;
  }
  const signal = AbortSignal.any([
    AbortSignal.timeout(fuji ? 20000 : 9000),
    signalFromClose(res),
  ]);
  try {
    if (fuji) {
      // Serialize the two tabs so a slow response cannot overwrite a refresh.
      const request = fujiQueue.then(() =>
        serveFuji(
          res,
          signal,
          req.headers["x-flyer-refresh"] === "1",
          typeof req.headers["x-flyer-version"] === "string"
            ? req.headers["x-flyer-version"]
            : undefined,
          typeof req.headers["x-flyer-period"] === "string"
            ? req.headers["x-flyer-period"]
            : undefined,
        ),
      );
      fujiQueue = request.catch(clearFuji);
      await request;
      return;
    }
    res.end(JSON.stringify(await readListing(req.url, signal)));
  } catch {
    if (!res.destroyed) res.writeHead(503).end(fuji ? undefined : "{}");
  }
}
function signalFromClose(res: ServerResponse) {
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  return controller.signal;
}
