import {
  corsoPdf,
  imagePattern,
  type Listing,
  sources,
  verticalViewer,
  yaokoImage,
} from "./official.ts";

// The public viewer lists issues in display order. Match both its publication
// window and the shopping dates printed in the title, in Japan time.
export function yaokoIssue(payload: unknown, now: Date) {
  const data = (
    payload as {
      data?: { shop_name: string; flyers: Record<string, unknown>[] };
    }
  )?.data;
  if (data?.shop_name !== "浦和パルコ店" || !Array.isArray(data.flyers))
    throw Error("Unexpected store");
  let nextStart = Infinity;
  for (const item of data.flyers) {
    const id = String(item.flyer_id);
    const title = String(item.title);
    const valid = period(title, now);
    if (!valid || !/^\d+$/.test(id) || item.viewer_url !== sources.yaoko + id)
      continue;
    const start = Date.parse(String(item.datetime_start));
    const end = Date.parse(String(item.datetime_end));
    if (start > now.getTime()) nextStart = Math.min(nextStart, start);
    if (start <= now.getTime() && now.getTime() < end)
      return {
        id,
        title,
        period: valid.label,
        endsAt: Math.min(nextStart, end, valid.endsAt),
      };
  }
  throw Error("No current issue");
}

export function yaokoPages(
  payload: unknown,
  issue: ReturnType<typeof yaokoIssue>,
): Listing {
  const data = (payload as { data?: Record<string, unknown> })?.data;
  if (!data || String(data.flyer_id) !== issue.id || data.title !== issue.title)
    throw Error("Mismatched issue");
  const count = Number(data.page_count);
  if (count !== 1 && count !== 2) throw Error("Unexpected page count");
  const images = [data.image, data.image2].slice(0, count).map((path) => {
    if (
      typeof path !== "string" ||
      !path.startsWith(`assets/flyer/${issue.id}/`)
    )
      throw Error("Unrelated image");
    const url = `${new URL(sources.yaoko).origin}/${path}`;
    if (!yaokoImage.test(url)) throw Error("Unexpected image");
    return url;
  });
  return { period: issue.period, images };
}

const day = 86400000;
const datePattern =
  /(\d{1,2})\s*[月/]\s*(\d{1,2})日?(?:\s*\([日月火水木金土]\))?\s*([〜~～－・-])\s*(?:(\d{1,2})\s*[月/]\s*)?(\d{1,2})日?/;
function jst(now: Date) {
  return new Date(now.getTime() + 9 * 3600000);
}
export function period(text: string, now: Date, posted?: string) {
  const m = text.normalize("NFKC").match(datePattern);
  if (!m) return;
  const [sm, sd, em, ed] = [+m[1], +m[2], +(m[4] || m[1]), +m[5]];
  const d = jst(now);
  const today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  for (const year of [
    d.getUTCFullYear() - 1,
    d.getUTCFullYear(),
    d.getUTCFullYear() + 1,
  ]) {
    const start = Date.UTC(year, sm - 1, sd);
    const end = Date.UTC(year + Number(sm > em), em - 1, ed);
    if (
      new Date(start).getUTCMonth() !== sm - 1 ||
      new Date(end).getUTCMonth() !== em - 1 ||
      (m[3] === "・" && end - start !== day) ||
      end < start ||
      end - start > 62 * day
    )
      continue;
    // Corso omits the year. Resolve it near the posting date so a past
    // sale cannot reappear as next year's preview.
    if (
      posted ? Math.abs(start - Date.parse(posted)) > 182 * day : start > today
    )
      continue;
    if (today <= end)
      return {
        upcoming: start > today,
        label: `${sm}/${sd}〜${em}/${ed}`,
        days: (end - start) / day + 1,
        endsAt: end + day - 9 * 3600000,
      };
  }
}

function attribute(tag: string, name: string) {
  return (
    tag.match(new RegExp(`\\s${name}="([^"]*)"`, "i"))?.[1] ?? ""
  ).replaceAll("&amp;", "&");
}
const issuePattern = /^https:\/\/promo\.hatobase\.jp\/flyers\/00502\/\d+\/\d+$/;
export function issueUrl(raw: string) {
  const url = new URL(raw, sources.yokado).href;
  if (!issuePattern.test(url)) throw Error("Unexpected issue");
  return url;
}
// Read text within the date label, including nested formatting. Never use
// dates from attributes or from a promotion after the label.
function labelPeriod(label: string, now: Date, container?: string) {
  const parts = [];
  let depth = 1;
  for (const [, close, tag, text] of label.matchAll(
    /<(\/?)([\w-]+)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^"'<>])*>|([^<]+)/g,
  )) {
    if (text) parts.push(text);
    else if (tag.toLowerCase() === container) {
      depth += close ? -1 : 1;
      if (!depth) return period(parts.join(""), now);
    }
  }
  if (!container) return period(parts.join(""), now);
}
export function currentIssue(html: string, now: Date) {
  const choices = [];
  for (const match of html.matchAll(
    /<a\s[^>]*href="[^"]*\/flyers\/00502\/\d+\/\d+"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const valid = labelPeriod(match[1], now);
    if (valid)
      choices.push({
        days: valid.days,
        href: attribute(match[0].split(">")[0], "href"),
      });
  }
  const best = choices.sort((a, b) => a.days - b.days)[0];
  return best ? issueUrl(best.href) : undefined;
}
export function yokado(html: string, now: Date): Listing {
  const label = attribute(
    html.match(/<meta name="description"[^>]+>/i)?.[0] ?? "",
    "content",
  );
  const valid = period(label, now);
  const images = new Set<string>();
  for (const [tag] of html.matchAll(/<img\s[^>]+>/gi)) {
    const src = attribute(tag, "src");
    if (
      imagePattern.test(src) &&
      attribute(tag, "alt") === `イトーヨーカドー 浦和店 ${label}`
    )
      images.add(src);
  }
  if (!valid || !images.size || images.size > 4)
    throw Error("No current issue");
  return { period: valid.label, images: [...images] };
}
export function inageya(html: string, now: Date): Listing {
  if (!html.includes("いなげや浦和ときわ店")) throw Error("Unexpected store");
  for (const [li] of html.matchAll(/<li\b[^>]*>[\s\S]*?<\/li>/gi)) {
    if (!li.includes("スマホ版")) continue;
    const tag = li.match(
      /<a\b[^>]*\surl="https:\/\/inageya-web\.net\/[^"]+"[^>]*>/i,
    )?.[0];
    if (!tag) continue;
    const viewer = attribute(tag, "url");
    const dates = /<([a-z][\w-]*)\b[^>]*\sclass="chirashiData"[^>]*>/i.exec(li);
    if (!dates) continue;
    const valid = labelPeriod(
      li.slice(dates.index + dates[0].length),
      now,
      dates[1].toLowerCase(),
    );
    if (valid && verticalViewer(viewer)) return { period: valid.label, viewer };
  }
  throw Error("No current viewer");
}

// Only the dated news entry and its own PDF link, never adjacent promotions.
export function fujiArticle(html: string, now: Date, selected?: string) {
  const entries = [];
  for (const [, posted, tag, title] of html.matchAll(
    /<p class="date">掲載日：(\d{4}-\d\d-\d\d)(?:<span[^>]*>[^<]*<\/span>)?\s*<\/p>\s*<h4>\s*(<a\s[^>]*>)\s*(富士ガーデンチラシ[^<]+)<\/a>/gi,
  )) {
    const age = now.getTime() - Date.parse(`${posted}T00:00:00+09:00`);
    if (!(age >= 0 && age < 90 * day)) continue;
    const url = attribute(tag, "href");
    const valid = period(title, now, posted);
    if (
      valid &&
      /^https:\/\/urawa-corso\.com\/shop\/item_news\.jsp\?id=\d+&shopid=90100&inc=0$/.test(
        url,
      )
    )
      entries.push({
        upcoming: valid.upcoming,
        url,
        title: title.trim(),
        period: valid.label,
        posted,
        endsAt: valid.endsAt,
      });
  }
  // Keep Corso order within each group. A client can only select a listed period.
  entries.sort((a, b) => Number(a.upcoming) - Number(b.upcoming));
  const entry =
    entries.find((e) => encodeURIComponent(e.period) === selected) ??
    entries[0];
  if (!entry) throw Error("No current article");
  return { ...entry, periods: [...new Set(entries.map((e) => e.period))] };
}
export function fujiLink(
  html: string,
  entry: ReturnType<typeof fujiArticle>,
): Listing {
  const article = html.match(
    /<article\b[^>]*class="shopnewsitem [^"]*\bmain\b[^"]*"[^>]*>[\s\S]*?<\/article>/i,
  )?.[0];
  if (
    !article?.includes(entry.title) ||
    !article.includes(`掲載日：${entry.posted}`)
  )
    throw Error("Mismatched news");
  const pdf = article.match(
    /<a\b[^>]*\shref="(https:\/\/urawa-corso\.com\/shop\/pdfimage\.jsp\?id=\d+)"/i,
  )?.[1];
  if (!pdf || !corsoPdf.test(pdf)) throw Error("No official PDF link");
  return { period: entry.period, pdf };
}
