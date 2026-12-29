import { fujiIssue, paperVersion, readListing } from "./delivery.ts";
import { CorsoError, readPaper } from "./fuji-pdf.ts";

interface Context {
  access?: object;
}
type Assets = Record<
  string,
  [mime: string, body: string | Uint8Array<ArrayBuffer>, etag?: string]
>;

// An untrusted hint can only suppress a body to its own caller. Never use it
// for authorization, to select a URL, or as content for another request.
async function fuji(req: Request, headers: Headers, signal: AbortSignal) {
  const issue = await fujiIssue(
    signal,
    req.headers.get("X-Flyer-Period") ?? undefined,
  );
  headers.set("X-Flyer-Ends-At", String(issue.endsAt));
  headers.set("X-Flyer-Source", issue.pdf);
  headers.set("X-Flyer-Period", issue.period);
  headers.set("X-Flyer-Periods", issue.periods);
  const version = req.headers.get("X-Flyer-Version");
  const hint = req.headers.get("X-Flyer-Hint") ?? "";
  const match = /^([a-f0-9]{64}):(\d{1,8}):(\d{13}):(\d{13})$/.exec(hint);
  if (match && req.headers.get("X-Flyer-Refresh") !== "1") {
    const [, sha, size, checked, until] = match;
    const now = Date.now();
    if (
      version === paperVersion(issue.key, sha) &&
      +size > 0 &&
      +size <= 12 * 1024 * 1024 &&
      +checked <= now &&
      now - Number(checked) < 3600000 &&
      now < +until &&
      +until <= issue.endsAt &&
      +until <= Number(checked) + 7 * 86400000
    ) {
      headers.set("X-Flyer-Version", version);
      headers.set("X-Flyer-Size", size);
      headers.set("X-Flyer-Reuse-Until", until);
      headers.set("X-Flyer-Hint", hint);
      return new Response(null, { status: 204, headers });
    }
  }
  const paper = await readPaper(issue.pdf, signal);
  const now = Date.now();
  if (now >= issue.endsAt) throw Error("Expired");
  const until = Math.min(issue.endsAt, paper.until);
  const size = String(paper.bytes.length);
  headers.set("X-Flyer-Size", size);
  headers.set("X-Flyer-SHA256", paper.sha256);
  if (paper.lastModified)
    headers.set("X-Flyer-Last-Modified", paper.lastModified);
  if (until > now) {
    const next = paperVersion(issue.key, paper.sha256);
    headers.set("X-Flyer-Version", next);
    headers.set("X-Flyer-Reuse-Until", String(until));
    headers.set("X-Flyer-Hint", [paper.sha256, size, now, until].join(":"));
    if (version === next) return new Response(null, { status: 204, headers });
  }
  headers.set("Content-Type", "application/pdf");
  headers.set("Content-Disposition", "inline");
  return new Response(paper.bytes, { headers });
}

export async function serve(
  req: Request,
  _env: unknown,
  ctx: Context,
  files: Assets,
) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Security-Policy": "frame-ancestors 'none'",
  });
  const deny = () => new Response(null, { status: 403, headers });
  const url = new URL(req.url);
  // Access owns the Google sign-in and email policy. Only trust the runtime.
  if (url.protocol !== "https:" || !ctx.access || url.search) return deny();
  const path = url.pathname;
  if (!path.startsWith("/listing/")) {
    if (req.method !== "GET" && req.method !== "HEAD") return deny();
    const file = files[path === "/" ? "/index.html" : path];
    if (!file) return new Response(null, { status: 404, headers });
    const etag = file[2];
    if (etag) {
      headers.set("Cache-Control", "private, no-cache, must-revalidate");
      // The same file may be transferred with different content encodings.
      headers.set("ETag", `W/${etag}`);
      const condition = req.headers.get("If-None-Match");
      if (
        condition === "*" ||
        condition
          ?.split(",")
          .some((tag) => tag.trim().replace(/^W\//, "") === etag)
      )
        return new Response(null, { status: 304, headers });
    }
    headers.set("Content-Type", file[0]);
    return new Response(req.method === "HEAD" ? null : file[1], { headers });
  }
  const h = req.headers;
  if (h.get("Sec-Fetch-Site") !== "same-origin") return deny();
  try {
    if (path === "/listing/fuji") {
      if (
        req.method !== "POST" ||
        h.has("Transfer-Encoding") ||
        (h.get("Content-Length") ?? "0") !== "0" ||
        h.get("Origin") !== url.origin ||
        h.get("Sec-Fetch-Dest") !== "empty" ||
        h.get("X-Flyer-View") !== "fuji" ||
        ![`${url.origin}/`, `${url.origin}/index.html`].includes(
          h.get("Referer") ?? "",
        )
      )
        return deny();
      // workerd represents an empty POST as a stream. Stop at the first byte.
      if (req.body) {
        for await (const chunk of req.body) {
          if (chunk.byteLength) return deny();
        }
      }
      return await fuji(req, headers, AbortSignal.timeout(20000));
    }
    if (
      req.method !== "GET" ||
      !["/listing/yaoko", "/listing/yokado", "/listing/inageya"].includes(path)
    )
      return deny();
    return Response.json(await readListing(path, AbortSignal.timeout(9000)), {
      headers,
    });
  } catch (error) {
    if (error instanceof CorsoError)
      headers.set("X-Flyer-Error", error.message);
    return new Response(null, { status: 503, headers });
  }
}
