import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Loading } from "./loading";
import type { Pages } from "./use-flyer";

function useZoom() {
  const ref = useRef<HTMLElement>(null);
  const [zoom, setZoom] = useState(100);
  const level = useRef(100);
  const scale = useCallback(
    (
      value: number,
      x?: number,
      y?: number,
      start?: { x: number; y: number; zoom: number },
    ) => {
      const paper = ref.current;
      if (!paper) return;
      x ??= paper.clientWidth / 2;
      y ??= paper.clientHeight / 2;
      const from = start ?? {
        x: paper.scrollLeft + x,
        y: paper.scrollTop + y,
        zoom: level.current,
      };
      const next = Math.min(400, Math.max(100, Math.round(value)));
      const ratio = next / from.zoom;
      // 次のタッチイベントまでに、サイズとスクロール位置を同時に調整する。
      paper.style.setProperty("--size", `${next}%`);
      paper.scrollTo(
        next === 100 ? 0 : from.x * ratio - x,
        next === 100 ? 0 : from.y * ratio - y,
      );
      level.current = next;
      setZoom(next);
    },
    [],
  );
  useLayoutEffect(() => {
    const paper = ref.current;
    if (!paper) return;
    let pinch:
      | { x: number; y: number; zoom: number; distance: number }
      | undefined;
    const touch = (event: TouchEvent) => {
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
        pinch = distance
          ? {
              x: paper.scrollLeft + x,
              y: paper.scrollTop + y,
              zoom: level.current,
              distance,
            }
          : undefined;
      } else if (pinch)
        scale((pinch.zoom * distance) / pinch.distance, x, y, pinch);
    };
    const reset = () => {
      pinch = undefined;
    };
    // React の touchstart はパッシブリスナーに委譲される。紙面内だけは既定の動作を抑止する必要がある。
    paper.addEventListener("touchstart", touch, { passive: false });
    paper.addEventListener("touchmove", touch, { passive: true });
    paper.addEventListener("touchend", reset);
    paper.addEventListener("touchcancel", reset);
    return () => {
      paper.removeEventListener("touchstart", touch);
      paper.removeEventListener("touchmove", touch);
      paper.removeEventListener("touchend", reset);
      paper.removeEventListener("touchcancel", reset);
    };
  }, [scale]);
  return { ref, zoom, scale };
}

export function Paper({
  pages,
  title,
  failed,
}: {
  pages: Pages;
  title: string;
  failed: () => void;
}) {
  const [page, setPage] = useState(0);
  const [ready, setReady] = useState(false);
  const { ref, zoom, scale } = useZoom();
  const side =
    pages.length === 2
      ? page === 0
        ? "表面"
        : "裏面"
      : `${page + 1} / ${pages.length}`;
  const alt = `${title} 公式チラシ ${side}`;

  useLayoutEffect(() => {
    if (ready) return;
    const timeout = window.setTimeout(failed, 15000);
    return () => clearTimeout(timeout);
  }, [ready, failed]);

  useLayoutEffect(() => {
    if (Array.isArray(pages)) return;
    const canvas =
      (page === 0 ? pages.takeFirst() : undefined) ??
      document.createElement("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", alt);
    canvas.hidden = true;
    ref.current?.replaceChildren(canvas);
    void pages.draw(canvas, page).then(
      () => {
        if (!canvas.isConnected) return;
        canvas.hidden = false;
        setReady(true);
      },
      () => {
        if (canvas.isConnected) failed();
      },
    );
  }, [ref, pages, page, alt, failed]);

  function turn(n: number) {
    scale(100);
    setReady(false);
    setPage(n);
  }
  return (
    <>
      <div id="notice" role="status">
        {!ready && <Loading label="紙面を読み込んでいます…" />}
      </div>
      <div className="tools" id="controls" hidden={!ready}>
        <div>
          <button
            type="button"
            id="previous"
            aria-label="前の面"
            disabled={page === 0}
            onClick={() => turn(page - 1)}
          >
            ‹
          </button>
          <output id="position" aria-label="表示面">
            {side}
          </output>
          <button
            type="button"
            id="next"
            aria-label="次の面"
            disabled={page === pages.length - 1}
            onClick={() => turn(page + 1)}
          >
            ›
          </button>
        </div>
        <div>
          <button
            type="button"
            id="smaller"
            aria-label="縮小"
            disabled={zoom === 100}
            onClick={() => scale(zoom - 50)}
          >
            −
          </button>
          <button
            type="button"
            id="fit"
            aria-label="幅に合わせる"
            onClick={() => scale(100)}
          >
            {zoom}%
          </button>
          <button
            type="button"
            id="bigger"
            aria-label="拡大"
            disabled={zoom === 400}
            onClick={() => scale(zoom + 50)}
          >
            ＋
          </button>
        </div>
      </div>
      <div id="view">
        <section ref={ref} tabIndex={ready ? 0 : -1} aria-label="チラシの紙面">
          {Array.isArray(pages) && (
            <img
              key={page}
              src={pages[page]}
              alt={alt}
              onLoad={() => setReady(true)}
              onError={failed}
            />
          )}
        </section>
      </div>
    </>
  );
}
