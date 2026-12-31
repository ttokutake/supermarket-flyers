import { useCallback, useLayoutEffect, useState } from "react";
import { fetchFuji, forgetFuji, openFuji } from "./fuji-reader";
import {
  corsoPdf,
  imagePattern,
  type Listing,
  revisitMs,
  verticalViewer,
  yaokoImage,
} from "./official";
import type { stores } from "./stores";

type Store = (typeof stores)[number];
export type Pages = string[] | Awaited<ReturnType<typeof openFuji>>;
type Issue = {
  pdf: string;
  period: string;
  label: string;
  periods?: { value: string; label: string }[];
};
type Flyer = {
  issue?: Issue;
  viewer?: string;
  period?: string;
  pages?: Pages;
  error?: string;
};

const recent = new Map<string, Listing>();
export async function authorized(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(8000);
  const session = await fetch("/", {
    method: "HEAD",
    cache: "no-store",
    redirect: "manual",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch(() => null);
  return session?.status === 200;
}

async function listing(id: string, signal: AbortSignal, refresh: boolean) {
  const saved = recent.get(id);
  recent.delete(id);
  if (!refresh && saved?.reuseUntil && Date.now() < saved.reuseUntil) {
    if (!(await authorized(signal))) throw Error("Access unavailable");
    if (Date.now() < saved.reuseUntil) return saved;
  }
  const response = await fetch(`/listing/${id}`, {
    signal,
    cache: "no-store",
    credentials: location.protocol === "https:" ? "same-origin" : "omit",
  });
  if (!response.ok) throw Error();
  return (await response.json()) as Listing;
}

function watchFujiEnd(
  endsAt: number,
  controller: AbortController,
  expire: () => void,
) {
  const { signal } = controller;
  let deadline: number;
  const check = () => {
    clearTimeout(deadline);
    if (signal.aborted) return;
    const remaining = endsAt - Date.now();
    if (remaining > 0) {
      // A published preview may be more than one browser timeout away.
      deadline = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
      return;
    }
    controller.abort();
    forgetFuji();
    expire();
  };
  signal.addEventListener("abort", () => clearTimeout(deadline), {
    once: true,
  });
  document.addEventListener("visibilitychange", check, { signal });
  check();
}

async function loadFuji(
  controller: AbortController,
  refresh: boolean,
  selected: string | undefined,
  show: (result: Flyer) => void,
) {
  const { signal } = controller;
  const response = await fetchFuji(signal, refresh, selected);
  if (signal.aborted) return;
  const problem = response.headers.get("X-Flyer-Error") ?? "";
  const pdf = response.headers.get("X-Flyer-Source");
  if (!pdf || !corsoPdf.test(pdf)) {
    forgetFuji();
    if (problem === "ended")
      return show({ error: "コルソでこのチラシの公開が終了しました。" });
    const failure = /^(shop|news)-(\d{3})$/.exec(problem);
    const error = failure
      ? `${failure[1] === "shop" ? "店舗ページ" : "チラシ記事"}を取得できませんでした（${failure[2]}）。`
      : response.status === 403
        ? "アプリからのリクエストが拒否されました（403）。"
        : "掲載中のチラシを確認できませんでした。";
    return show({ error });
  }
  const endsAt = Number(response.headers.get("X-Flyer-Ends-At"));
  if (!Number.isSafeInteger(endsAt) || endsAt <= 0) throw Error();
  watchFujiEnd(endsAt, controller, () =>
    show({
      error:
        "このチラシの掲載期間は終了しました。「更新」で新しいチラシを確認できます。",
    }),
  );
  if (signal.aborted) return;
  const period = response.headers.get("X-Flyer-Period") ?? "";
  const issue = {
    pdf,
    period,
    label: decodeURIComponent(period),
    periods: response.headers
      .get("X-Flyer-Periods")
      ?.split(",")
      .map((value) => ({ value, label: decodeURIComponent(value) })),
  };
  show({ issue });
  try {
    if (
      !response.ok ||
      response.headers.get("content-type") !== "application/pdf"
    )
      throw Error();
    const pages = await openFuji(response, signal);
    if (!signal.aborted) show({ issue, pages });
  } catch {
    if (signal.aborted) return;
    const failure = /^pdf-(\d{3})$/.exec(problem);
    show({
      issue,
      error: failure
        ? `公式PDFを取得できませんでした（${failure[1]}）。`
        : "紙面を表示できませんでした。",
    });
  }
}

export function useFlyer(id: Store["id"], refresh: boolean, selected?: string) {
  const [flyer, show] = useState<Flyer>({});
  // Close the document before React removes its canvas so a validated first
  // page can be parked briefly for a matching 204.
  useLayoutEffect(() => {
    if (id === "garden") return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      if (id === "fuji") return loadFuji(controller, refresh, selected, show);
      const data = await listing(id, signal, refresh);
      if (signal.aborted) return;
      const { period, viewer, images } = data;
      if (id === "inageya" && viewer && verticalViewer(viewer))
        return show({ period, viewer });
      if (
        (id === "yokado" || id === "yaoko") &&
        images?.length &&
        images.every((s) =>
          (id === "yaoko" ? yaokoImage : imagePattern).test(s),
        )
      ) {
        const remaining = (data.reuseUntil ?? 0) - Date.now();
        if (remaining > 0 && remaining <= revisitMs) {
          recent.set(id, data);
          window.setTimeout(() => {
            if (recent.get(id) === data) recent.delete(id);
          }, remaining);
        }
        return show({ period, pages: images });
      }
      throw Error();
    }
    void load().catch(() => {
      if (signal.aborted) return;
      if (id === "fuji") forgetFuji();
      show({
        error:
          id === "fuji"
            ? "コルソの「ショップニュース」で富士ガーデンのチラシを選んでください。"
            : "掲載期間内の紙面を確認できませんでした。公式サイトでご確認ください。",
      });
    });
    return () => controller.abort();
  }, [id, refresh, selected]);

  const failed = useCallback(() => {
    if (id === "fuji") forgetFuji();
    else recent.delete(id);
    show((prev) => ({
      ...prev,
      pages: undefined,
      error: "紙面を表示できませんでした。公式サイトでご確認ください。",
    }));
  }, [id]);
  return { ...flyer, failed };
}
