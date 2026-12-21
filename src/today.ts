import { samplePages, samples } from "./demo";
import { fetchFuji, forgetFuji, openFuji } from "./fuji-reader";
import scene from "./market.svg?raw";
import {
  corsoPdf,
  gardenPrint,
  gardenThemes,
  imagePattern,
  type Listing,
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
const demo = document.documentElement.hasAttribute("data-demo");
const panel = el("#shop");
const view = el("#view");
const origin = el("#origin");
const notice = el("#notice");
const fallback = el("#alternative");
const controls = el("#controls");
const official = el<HTMLAnchorElement>("#official");
const go = el<HTMLAnchorElement>("#go");
if (demo) {
  official.removeAttribute("href");
  go.removeAttribute("href");
}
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
  tab.textContent = demo ? samples[store.id][0] : store.tab;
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
  function scale(value: number) {
    const ratio = value / zoom;
    const x =
      (paper.scrollLeft + paper.clientWidth / 2) * ratio -
      paper.clientWidth / 2;
    const y =
      (paper.scrollTop + paper.clientHeight / 2) * ratio -
      paper.clientHeight / 2;
    zoom = value;
    paper.style.setProperty("--size", `${value}%`);
    paper.scrollTo(value === 100 ? 0 : x, value === 100 ? 0 : y);
    btn("fit").textContent = `${value}%`;
    btn("smaller").disabled = value === 100;
    btn("bigger").disabled = value === 400;
  }
  function draw(n: number) {
    const side =
      images.length === 2
        ? n === 0
          ? "表面"
          : "裏面"
        : `${n + 1} / ${images.length}`;
    const alt = demo
      ? `${samples[stores[active].id][0]} デモチラシ ${side}`
      : `${stores[active].name} ${stores[active].branch} 公式チラシ ${side}`;
    const img = Array.isArray(images)
      ? new Image()
      : document.createElement("canvas");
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
        if (demo) {
          view.replaceChildren();
          controls.hidden = true;
          notice.textContent =
            "デモ紙面を表示できませんでした。更新をお試しください。";
          return;
        }
        if (!Array.isArray(images)) forgetFuji();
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
  draw(0);
}

function day() {
  return new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo" }).format(
    new Date(),
  );
}
let lastDay = "";
async function show(index: number, refresh = false) {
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
  if (demo) {
    el("h2").textContent = samples[id][0];
    origin.textContent = "架空の店舗・商品価格です";
    official.textContent = "デモ";
    return pictures(samplePages(id), signal);
  }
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
    const response =
      id === "fuji"
        ? await fetchFuji(signal, refresh)
        : await fetch(`/listing/${id}`, {
            signal,
            cache: "no-store",
            credentials:
              location.protocol === "https:" ? "same-origin" : "omit",
          });
    if (signal.aborted) return;
    if (id === "fuji") {
      const pdf = response.headers.get("x-flyer-source");
      if (!pdf || !corsoPdf.test(pdf)) throw Error();
      official.href = go.href = pdf;
      official.firstChild?.replaceWith(document.createTextNode("公式PDF"));
      origin.textContent = `${origins.fuji} ・ ${decodeURIComponent(response.headers.get("x-flyer-period") ?? "")}`;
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
          alternative("紙面を表示できませんでした。", "公式PDFを開く");
        }
      }
      return;
    }
    if (!response.ok) throw Error();
    const data: Listing = await response.json();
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
    )
      return pictures(data.images, signal);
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
btn("refresh").onclick = () => show(active, true);
window.addEventListener("hashchange", () => show(selectedIndex(location.hash)));
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && day() !== lastDay) void show(active);
});
void show(active);
