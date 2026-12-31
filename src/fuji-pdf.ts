import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { corsoPdf } from "./official.ts";

const limit = 12 * 1024 * 1024;

// 認証済みの閲覧者に伝えてよいのは、処理段階と HTTP ステータスだけ。
export class CorsoError extends Error {}

export async function fetchCorso(
  url: string,
  signal: AbortSignal,
  stage: "shop" | "news" | "pdf",
) {
  const response = await fetch(url, {
    signal,
    redirect: "manual",
    credentials: "omit",
    cache: "no-store",
    headers: {
      Accept: stage === "pdf" ? "application/pdf" : "text/html",
      "User-Agent": "Supermarket-Flyers/1.0",
      "Accept-Language": "ja",
    },
  });
  if (response.status !== 200 || response.redirected) {
    await response.body?.cancel();
    throw new CorsoError(`${stage}-${response.status}`);
  }
  return response;
}

// 転送を含むすべての応答で、明示されたキャッシュ指示に従う。
export function allowsReuse(headers: Headers) {
  return !(
    ["cache-control", "pragma", "expires", "age"].some((key) =>
      headers.has(key),
    ) || headers.get("vary")?.includes("*")
  );
}

export function reuseUntil(headers: Headers, now: number) {
  return allowsReuse(headers) ? now + 7 * 86400000 : 0;
}

// 内部専用。唯一の呼び出し元が、検証済みのコルソの記事から取得した URL を渡す。
export async function readPaper(url: string, signal: AbortSignal) {
  if (!corsoPdf.test(url) || new URL(url).href !== url)
    throw Error("Invalid paper");
  const response = await fetchCorso(url, signal, "pdf");
  const reader = response.body?.getReader();
  if (!reader) throw Error("Empty response");
  try {
    if (
      response.headers
        .get("content-type")
        ?.split(";")[0]
        .trim()
        .toLowerCase() !== "application/pdf" ||
      Number(response.headers.get("content-length")) > limit
    )
      throw Error("Unavailable PDF");
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw Error("PDF too large");
      chunks.push(value);
    }
    const bytes = Buffer.concat(chunks, length);
    if (
      !bytes.subarray(0, 5).equals(Buffer.from("%PDF-")) ||
      !bytes.subarray(-1024).includes("%%EOF")
    )
      throw Error("Invalid PDF");
    const modified = response.headers.get("last-modified");
    return {
      bytes,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      lastModified:
        modified && Number.isFinite(Date.parse(modified))
          ? modified
          : undefined,
      until: reuseUntil(response.headers, Date.now()),
    };
  } finally {
    await reader.cancel();
  }
}
