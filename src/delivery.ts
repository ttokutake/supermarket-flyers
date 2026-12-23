import { createHash } from "node:crypto";
import { CorsoError, fetchCorso } from "./fuji-pdf.ts";
import {
  currentIssue,
  fujiArticle,
  fujiLink,
  inageya,
  issueUrl,
  yaokoIssue,
  yaokoPages,
  yokado,
} from "./listings.ts";
import { sources } from "./official.ts";

async function metadata(url: string, signal: AbortSignal, type = "text/html") {
  const response = await fetch(url, {
    redirect: "manual",
    headers: { Accept: type },
    signal,
  });
  return readMetadata(response, type);
}

async function readMetadata(response: Response, type = "text/html") {
  if (
    !response.ok ||
    !response.headers.get("content-type")?.startsWith(type) ||
    !response.body
  ) {
    await response.body?.cancel();
    throw Error("Unavailable");
  }
  let html = "";
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      if (html.length > (type === "application/json" ? 100000 : 1500000))
        throw Error("Unexpected size");
    }
  } finally {
    await reader.cancel();
  }
  const text = html + decoder.decode();
  if (type === "application/json") return text;
  return text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
}

async function readYaoko(now: Date, signal: AbortSignal) {
  const base = new URL("/api/", sources.yaoko);
  const list = new URL("flyers?shop_code=1188", base);
  const issue = yaokoIssue(
    JSON.parse(await metadata(list.href, signal, "application/json")),
    now,
  );
  const detail = new URL(`flyer?shop_code=1188&flyer_id=${issue.id}`, base);
  return yaokoPages(
    JSON.parse(await metadata(detail.href, signal, "application/json")),
    issue,
  );
}

async function readYokado(now: Date, signal: AbortSignal) {
  // Only a published /new redirect and, if needed, one linked issue for this store.
  const r = await fetch(sources.yokado, {
    redirect: "manual",
    signal,
    headers: { Accept: "text/html" },
  });
  await r.body?.cancel();
  const location = r.headers.get("location");
  if (!location || ![301, 302, 303, 307, 308].includes(r.status))
    throw Error("No issue link");
  const first = issueUrl(location);
  const html = await metadata(first, signal);
  const selected = currentIssue(html, now);
  return yokado(
    selected && selected !== first ? await metadata(selected, signal) : html,
    now,
  );
}

export async function readListing(path: string, signal: AbortSignal) {
  const now = new Date();
  if (path === "/listing/yaoko") return readYaoko(now, signal);
  if (path === "/listing/yokado") return readYokado(now, signal);
  if (path === "/listing/inageya")
    return inageya(await metadata(sources.inageya, signal), now);
  throw Error("Unsupported listing");
}
export async function fujiIssue(signal: AbortSignal) {
  const shop = await fetchCorso(sources.fuji, signal, "shop");
  const entry = fujiArticle(await readMetadata(shop), new Date());
  const news = await fetchCorso(entry.url, signal, "news");
  const article = await readMetadata(news);
  if (
    /<div class="out_term">\s*この情報は公開期間が終了しています/.test(article)
  )
    throw new CorsoError("ended");
  const { pdf } = fujiLink(article, entry);
  if (!pdf || Date.now() >= entry.endsAt) throw Error("No current PDF");
  const key = JSON.stringify([
    entry.url,
    entry.posted,
    entry.title,
    entry.endsAt,
    pdf,
  ]);
  return {
    pdf,
    key,
    endsAt: entry.endsAt,
    period: encodeURIComponent(entry.period),
  };
}
export function paperVersion(key: string, sha256: string) {
  return createHash("sha256")
    .update(JSON.stringify([key, sha256]))
    .digest("hex");
}
