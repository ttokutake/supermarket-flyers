import { fetchFuji, forgetFuji, openFuji } from "./fuji-reader";
import scene from "./market.svg?raw";
import {
  corsoPdf,
  gardenPrint,
  gardenThemes,
  imagePattern,
  type Listing,
  revisitMs,
  sources,
  verticalViewer,
  yaokoImage,
} from "./official";
import { move, selectedIndex, stores } from "./stores";

function el<T extends HTMLElement = HTMLElement>(selector: string) {
  const node = document.querySelector<T>(selector);
  if (!node) throw Error(selector);
  return node;
}
const btn = (id: string) => el<HTMLButtonElement>(`#${id}`);
const panel = el("#shop");
const view = el("#view");
const origin = el("#origin");
const notice = el("#notice");
const fallback = el("#alternative");
const controls = el("#controls");
const official = el<HTMLAnchorElement>("#official");
const go = el<HTMLAnchorElement>("#go");
const origins = {
  yaoko: "ヤオコー公式チラシ",
  inageya: "いなげや公式・スマホ版",
  yokado: "イトーヨーカドー公式",
  fuji: "浦和コルソ公式",
  garden: "公式配信「未来のチラシ」",
};
let active = selectedIndex(location.hash);
let controller = new AbortController();
let timer: number | undefined;
el("#scene").innerHTML = scene;

function choose(index: number) {
  history.replaceState(null, "", `#${stores[index].id}`);
  if (active !== index) void show(index);
}
const tabs = stores.map((store, index) => {
  const tab = document.createElement("button");
  tab.id = store.id;
  tab.role = "tab";
  tab.setAttribute("aria-controls", "shop");
  tab.textContent = store.tab;
  tab.onclick = () => choose(index);
  tab.onkeydown = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const next = move(index, e.key);
    if (next === undefined) return;
    e.preventDefault();
    choose(next);
    tabs[next].focus();
  };
  el("[role=tablist]").append(tab);
  return tab;
});

function alternative(reason: string, label = "公式チラシを開く") {
  clearTimeout(timer);
  view.replaceChildren();
  controls.hidden = true;
  notice.textContent = "";
  el("#reason").textContent = reason;
  go.textContent = label;
  fallback.hidden = false;
}

function frame(url: string, signal: AbortSignal) {
  clearTimeout(timer);
  const page = document.createElement("iframe");
  page.title = origin.textContent || "公式チラシ";
  page.src = url;
  // The cross-origin load event cannot tell us if the flyer actually rendered.
  // Keep the original site link available even after load.
  page.onload = () => {
    if (signal.aborted || !page.isConnected) return;
    clearTimeout(timer);
    notice.textContent = "";
  };
  timer = window.setTimeout(() => {
    if (url === gardenPrint) {
      const link = document.createElement("a");
      link.href = gardenPrint;
      link.textContent = "印刷版を直接開く";
      notice.replaceChildren("読み込みに時間がかかっています。", link);
      return;
    }
    notice.textContent =
      "読み込みに時間がかかっています。「公式で開く」もお試しください。";
  }, 10500);
  view.replaceChildren(page);
  return page;
}

function garden(signal: AbortSignal) {
  const page = frame(gardenPrint, signal);
  page.title = "未来のチラシ 浦和店 印刷版";
  page.className = "printed";
  // Size the outer frame only. The provider's print layout is fixed at 1126px.
  const resize = () => {
    page.style.setProperty("--ratio", String(view.clientWidth / 1152));
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(view);
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
}

function pictures(
  images: string[] | Awaited<ReturnType<typeof openFuji>>,
  signal: AbortSignal,
) {
  const paper = document.createElement("section");
  paper.tabIndex = 0;
  paper.setAttribute("aria-label", "チラシの紙面");
  view.replaceChildren(paper);
  let zoom = 100;
  function anchor(x: number, y: number) {
    return { x: paper.scrollLeft + x, y: paper.scrollTop + y, zoom };
  }
  function scale(
    value: number,
    x = paper.clientWidth / 2,
    y = paper.clientHeight / 2,
    from = anchor(x, y),
  ) {
    zoom = Math.min(400, Math.max(100, Math.round(value)));
    const ratio = zoom / from.zoom;
    paper.style.setProperty("--size", `${zoom}%`);
    paper.scrollTo(
      zoom === 100 ? 0 : from.x * ratio - x,
      zoom === 100 ? 0 : from.y * ratio - y,
    );
    btn("fit").textContent = `${zoom}%`;
    btn("smaller").disabled = zoom === 100;
    btn("bigger").disabled = zoom === 400;
  }

  // Keep the point under the initial midpoint between the two fingers.
  let pinch: (ReturnType<typeof anchor> & { distance: number }) | undefined;
  function touch(event: TouchEvent) {
    const touches = event.targetTouches;
    if (touches.length !== 2) {
      pinch = undefined;
      return;
    }
    const [a, b] = touches;
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const rect = paper.getBoundingClientRect();
    const x = (a.clientX + b.clientX) / 2 - rect.left;
    const y = (a.clientY + b.clientY) / 2 - rect.top;
    if (event.type === "touchstart") {
      if (event.cancelable) event.preventDefault();
      pinch = distance ? { ...anchor(x, y), distance } : undefined;
    } else if (pinch) {
      scale((pinch.zoom * distance) / pinch.distance, x, y, pinch);
    }
  }
  paper.ontouchstart = touch;
  paper.addEventListener("touchmove", touch, { passive: true });
  paper.ontouchend = paper.ontouchcancel = () => {
    pinch = undefined;
  };
  function draw(n: number) {
    pinch = undefined;
    const side =
      images.length === 2
        ? n === 0
          ? "表面"
          : "裏面"
        : `${n + 1} / ${images.length}`;
    const alt = `${stores[active].name} ${stores[active].branch} 公式チラシ ${side}`;
    const img = Array.isArray(images)
      ? new Image()
      : ((n === 0 ? images.takeFirst() : undefined) ??
        document.createElement("canvas"));
    if (img instanceof HTMLImageElement) img.alt = alt;
    else {
      img.setAttribute("role", "img");
      img.setAttribute("aria-label", alt);
      img.hidden = true;
    }
    notice.textContent = "紙面を読み込んでいます…";
    clearTimeout(timer);
    const ready = () => {
      if (signal.aborted || !img.isConnected) return;
      img.hidden = false;
      clearTimeout(timer);
      notice.textContent = "";
      controls.hidden = false;
      scale(100);
    };
    const failed = () => {
      if (!signal.aborted && img.isConnected) {
        if (Array.isArray(images)) recent.delete(stores[active].id);
        else forgetFuji();
        alternative(
          "紙面を表示できませんでした。公式サイトでご確認ください。",
          Array.isArray(images) ? "公式チラシを開く" : "公式PDFを開く",
        );
      }
    };
    timer = window.setTimeout(failed, 15000);
    el("#position").textContent = side;
    btn("previous").disabled = n === 0;
    btn("next").disabled = n === images.length - 1;
    btn("previous").onclick = () => draw(n - 1);
    btn("next").onclick = () => draw(n + 1);
    paper.replaceChildren(img);
    if (img instanceof HTMLImageElement && Array.isArray(images)) {
      img.onload = ready;
      img.onerror = failed;
      img.src = images[n];
    } else if (img instanceof HTMLCanvasElement && !Array.isArray(images)) {
      void images.draw(img, n).then(ready, failed);
    }
  }
  btn("smaller").onclick = () => scale(zoom - 50);
  btn("bigger").onclick = () => scale(zoom + 50);
  btn("fit").onclick = () => scale(100);
  signal.addEventListener(
    "abort",
    () => {
      for (const id of ["smaller", "bigger", "fit", "previous", "next"])
        btn(id).onclick = null;
    },
    { once: true },
  );
  draw(0);
}

const recent = new Map<string, Listing>();
async function authorized(signal?: AbortSignal) {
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

// An issue can outlive its reusable bytes, or forbid reuse altogether.
function watchFujiEnd(endsAt: number, signal: AbortSignal) {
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
    origin.textContent = origins.fuji;
    official.href = go.href = sources.fuji;
    official.firstChild?.replaceWith(document.createTextNode("公式で開く"));
    alternative(
      "このチラシの掲載期間は終了しました。「更新」で新しいチラシを確認できます。",
      "コルソの新着を開く",
    );
  };
  signal.addEventListener("abort", () => clearTimeout(deadline), {
    once: true,
  });
  document.addEventListener("visibilitychange", check, { signal });
  check();
}

function day() {
  return new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo" }).format(
    new Date(),
  );
}
let lastDay = "";
async function show(index: number, refresh = false, selected?: string) {
  controller.abort();
  controller = new AbortController();
  clearTimeout(timer);
  const { signal } = controller;
  active = index;
  lastDay = day();
  const { id, name, branch } = stores[index];
  tabs.forEach((tab, i) => {
    tab.tabIndex = index === i ? 0 : -1;
    tab.setAttribute("aria-selected", String(index === i));
  });
  panel.setAttribute("aria-labelledby", id);
  panel.dataset.shop = id;
  const themes = el("#themes");
  themes.hidden = true;
  themes.replaceChildren();
  view.replaceChildren();
  controls.hidden = fallback.hidden = true;
  el("h2").textContent = `${name} ${branch}`;
  origin.textContent = origins[id];
  official.href = go.href = sources[id];
  official.firstChild?.replaceWith(document.createTextNode("公式で開く"));
  notice.textContent = "公式チラシを読み込んでいます…";
  if (id === "garden") {
    for (const item of gardenThemes(new Date())) {
      const link = document.createElement("a");
      link.href = item.href;
      link.textContent = item.title;
      const period = document.createElement("span");
      period.textContent = `${item.period} ↗`;
      link.append(period);
      themes.append(link);
    }
    themes.hidden = !themes.childElementCount;
    return garden(signal);
  }
  try {
    if (id === "fuji") {
      const response = await fetchFuji(signal, refresh, selected);
      if (signal.aborted) return;
      const problem = response.headers.get("X-Flyer-Error") ?? "";
      const pdf = response.headers.get("x-flyer-source");
      if (!pdf || !corsoPdf.test(pdf)) {
        forgetFuji();
        if (problem === "ended")
          return alternative(
            "コルソでこのチラシの公開が終了しました。",
            "コルソの新着を開く",
          );
        const failure = /^(shop|news)-(\d{3})$/.exec(problem);
        const reason = failure
          ? `${failure[1] === "shop" ? "店舗ページ" : "チラシ記事"}を取得できませんでした（${failure[2]}）。`
          : response.status === 403
            ? "アプリからのリクエストが拒否されました（403）。"
            : "掲載中のチラシを確認できませんでした。";
        return alternative(reason, "コルソの新着を開く");
      }
      const endsAt = Number(response.headers.get("X-Flyer-Ends-At"));
      if (!Number.isSafeInteger(endsAt) || endsAt <= 0) throw Error();
      watchFujiEnd(endsAt, signal);
      if (signal.aborted) return;
      official.href = go.href = pdf;
      official.firstChild?.replaceWith(document.createTextNode("公式PDF"));
      const period = response.headers.get("X-Flyer-Period") ?? "";
      const periods = response.headers.get("X-Flyer-Periods")?.split(",");
      if (periods && periods.length > 1) {
        const select = document.createElement("select");
        select.setAttribute("aria-label", "チラシの期間");
        for (const value of periods)
          select.add(
            new Option(
              decodeURIComponent(value),
              value,
              false,
              value === period,
            ),
          );
        select.onchange = () => show(index, false, select.value);
        origin.replaceChildren(origins.fuji, " ", select);
      } else
        origin.textContent = `${origins.fuji} ・ ${decodeURIComponent(period)}`;
      try {
        if (
          !response.ok ||
          response.headers.get("content-type") !== "application/pdf"
        )
          throw Error();
        const pages = await openFuji(response, signal);
        if (!signal.aborted) pictures(pages, signal);
      } catch {
        if (!signal.aborted) {
          const failure = /^pdf-(\d{3})$/.exec(problem);
          alternative(
            failure
              ? `公式PDFを取得できませんでした（${failure[1]}）。`
              : "紙面を表示できませんでした。",
            "公式PDFを開く",
          );
        }
      }
      return;
    }
    const data = await listing(id, signal, refresh);
    if (signal.aborted) return;
    origin.textContent = `${origins[id]} ・ ${data.period}`;
    if (id === "inageya" && data.viewer && verticalViewer(data.viewer))
      return frame(data.viewer, signal);
    if (
      (id === "yokado" || id === "yaoko") &&
      data.images?.length &&
      data.images.every((s) =>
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
      return pictures(data.images, signal);
    }
    throw Error();
  } catch {
    if (!signal.aborted && id === "fuji") {
      forgetFuji();
      return alternative(
        "コルソの「ショップニュース」で富士ガーデンのチラシを選んでください。",
        "コルソの新着を開く",
      );
    }
    if (!signal.aborted)
      alternative(
        "掲載期間内の紙面を確認できませんでした。公式サイトでご確認ください。",
      );
  }
}
btn("refresh").onclick = () =>
  show(active, true, origin.querySelector("select")?.value);
window.addEventListener("hashchange", () => show(selectedIndex(location.hash)));
document.addEventListener("visibilitychange", async () => {
  if (document.hidden) return;
  // A Home Screen app can resume an existing page long after Access expired.
  if (matchMedia("(display-mode: standalone)").matches && !(await authorized()))
    return location.reload();
  if (day() !== lastDay) void show(active);
});
void show(active);
