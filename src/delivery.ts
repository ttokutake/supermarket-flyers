import { createHash } from "node:crypto";
import { allowsReuse, CorsoError, fetchCorso } from "./fuji-pdf.ts";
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
import { type Listing, revisitMs, sources } from "./official.ts";

type Get = (url: string, type?: string) => Promise<Response>;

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
  // Ignore script templates when searching for listings. These fragments
  // are only for metadata extraction, never for rendering as HTML.
  const markup = text.split(
    /<script(?=[\s/>])[\s\S]*?(?:<\/script(?=[\s/>])[^>]*>|$)/gi,
  );
  return markup.join("\n");
}

async function readYaoko(now: Date, get: Get) {
  const json = async (url: URL) => {
    const type = "application/json";
    return JSON.parse(await readMetadata(await get(url.href, type), type));
  };
  const base = new URL("/api/", sources.yaoko);
  const list = new URL("flyers?shop_code=1188", base);
  const issue = yaokoIssue(await json(list), now);
  const detail = new URL(`flyer?shop_code=1188&flyer_id=${issue.id}`, base);
  const pages = yaokoPages(await json(detail), issue);
  if (Date.now() >= issue.endsAt) throw Error("Expired");
  return { ...pages, reuseUntil: issue.endsAt };
}

async function readYokado(now: Date, get: Get) {
  const metadata = async (url: string) => readMetadata(await get(url));
  // Only a published /new redirect and, if needed, one linked issue for this store.
  const r = await get(sources.yokado);
  await r.body?.cancel();
  const location = r.headers.get("location");
  if (!location || ![301, 302, 303, 307, 308].includes(r.status))
    throw Error("No issue link");
  const first = issueUrl(location);
  const html = await metadata(first);
  const selected = currentIssue(html, now);
  return yokado(
    selected && selected !== first ? await metadata(selected) : html,
    now,
  );
}

export async function readListing(path: string, signal: AbortSignal) {
  const now = new Date();
  // Both stores use whole shopping days in Japan. Never carry a selection
  // across midnight, even when this issue will still be available tomorrow.
  const midnight =
    Math.floor((+now + 9 * 3600000) / 86400000) * 86400000 + 15 * 3600000;
  let until = Math.min(+now + revisitMs, midnight);
  const get: Get = async (url, type = "text/html") => {
    const response = await fetch(url, {
      redirect: "manual",
      headers: { Accept: type },
      signal,
    });
    if (!allowsReuse(response.headers)) until = 0;
    return response;
  };
  if (path === "/listing/inageya")
    return inageya(await readMetadata(await get(sources.inageya)), now);
  let listing: Listing;
  if (path === "/listing/yaoko") listing = await readYaoko(now, get);
  else if (path === "/listing/yokado") listing = await readYokado(now, get);
  else throw Error("Unsupported listing");
  if (Date.now() >= midnight) throw Error("Expired");
  listing.reuseUntil = Math.min(until, listing.reuseUntil ?? until);
  return listing;
}
export async function fujiIssue(signal: AbortSignal, selected?: string) {
  const shop = await fetchCorso(sources.fuji, signal, "shop");
  const entry = fujiArticle(await readMetadata(shop), new Date(), selected);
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
    periods: entry.periods.map(encodeURIComponent).join(","),
  };
}
export function paperVersion(key: string, sha256: string) {
  return createHash("sha256")
    .update(JSON.stringify([key, sha256]))
    .digest("hex");
}
