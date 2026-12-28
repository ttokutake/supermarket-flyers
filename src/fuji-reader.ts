interface DocumentPages {
  numPages: number;
  getPage(n: number): Promise<{
    getViewport(options: { scale: number }): { width: number; height: number };
    render(options: { canvas: HTMLCanvasElement; viewport: object }): {
      promise: Promise<void>;
    };
    cleanup(): void;
  }>;
}
interface Reader {
  PDFWorker: new () => { destroy(): void };
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(options: object): {
    promise: Promise<DocumentPages>;
    destroy(): Promise<void>;
  };
}

type DisplayedPaper = {
  version: string;
  blob: Blob;
  until: number;
  hint: string | null;
};
let displayed: DisplayedPaper | undefined;
// Share only the renderer. Each viewing still owns and destroys its document.
let renderer: InstanceType<Reader["PDFWorker"]> | undefined;
let idle: number | undefined;
let expiry: number | undefined;
// One detached first page. Never reuse it without a matching 204.
let parked: { canvas: HTMLCanvasElement; until: number } | undefined;
let release: number | undefined;
function discardPage() {
  clearTimeout(release);
  if (parked) {
    parked.canvas.oncontextlost = null;
    parked.canvas.width = 0;
  }
  parked = undefined;
}
function midnight() {
  return (
    Math.floor((Date.now() + 9 * 3600000) / 86400000) * 86400000 + 15 * 3600000
  );
}
export function forgetFuji() {
  discardPage();
  clearTimeout(expiry);
  displayed = undefined;
}
export async function fetchFuji(
  signal: AbortSignal,
  refresh: boolean,
  period?: string,
) {
  const send = (version?: string) =>
    fetch("/listing/fuji", {
      signal,
      cache: "no-store",
      credentials: location.protocol === "https:" ? "same-origin" : "omit",
      method: "POST",
      headers: {
        "X-Flyer-View": "fuji",
        ...(period ? { "X-Flyer-Period": period } : {}),
        ...(refresh ? { "X-Flyer-Refresh": "1" } : {}),
        ...(version ? { "X-Flyer-Version": version } : {}),
        ...(version && displayed?.hint
          ? { "X-Flyer-Hint": displayed.hint }
          : {}),
      },
    });
  if (displayed && displayed.until <= Date.now()) forgetFuji();
  const response = await send(displayed?.version);
  signal.throwIfAborted();
  const saved = displayed;
  if (response.status !== 204) {
    forgetFuji();
    return response;
  }
  if (
    !saved ||
    saved.until <= Date.now() ||
    !(Number(response.headers.get("X-Flyer-Reuse-Until")) > Date.now()) ||
    response.headers.get("X-Flyer-Version") !== saved.version ||
    Number(response.headers.get("X-Flyer-Size")) !== saved.blob.size
  ) {
    // A tab can lose its in-memory copy while the server checks the issue.
    forgetFuji();
    return send();
  }
  const headers = new Headers(response.headers);
  headers.set("Content-Type", "application/pdf");
  return new Response(saved.blob, { headers });
}

export async function openFuji(response: Response, signal: AbortSignal) {
  const src = "/fuji-reader/pdf.min.mjs";
  const [pdf, blob]: [Reader, Blob] = await Promise.all([
    import(/* @vite-ignore */ src),
    response.blob(),
  ]);
  const version = response.headers.get("X-Flyer-Version");
  const until = Number(response.headers.get("X-Flyer-Reuse-Until"));
  let candidate: DisplayedPaper | undefined;
  if (
    version &&
    /^[0-9a-f]{64}$/.test(version) &&
    Number(response.headers.get("X-Flyer-Size")) === blob.size &&
    until > Date.now() &&
    until <= Date.now() + 7 * 86400000
  )
    candidate = {
      version,
      until,
      blob,
      hint: response.headers.get("X-Flyer-Hint"),
    };
  // PDF.js transfers its buffer to the worker. Keep an immutable Blob for a 204.
  const data = await blob.arrayBuffer();
  signal.throwIfAborted();
  pdf.GlobalWorkerOptions.workerSrc = "/fuji-reader/pdf.worker.min.mjs";
  clearTimeout(idle);
  renderer ??= new pdf.PDFWorker();
  const task = pdf.getDocument({
    worker: renderer,
    data,
    isEvalSupported: false,
    useWasm: false,
    enableXfa: false,
    stopAtErrors: true,
    maxImageSize: 48000000,
  });
  const dayEnd = midnight();
  let front: HTMLCanvasElement | undefined;
  const close = () => {
    if (front?.isConnected && displayed && displayed.version === version) {
      const until = Math.min(displayed.until, dayEnd, Date.now() + 30_000);
      if (
        until > Date.now() &&
        front.width * front.height * 4 <= 34 * 1024 * 1024
      ) {
        front.remove();
        front.oncontextlost = discardPage;
        parked = { canvas: front, until };
        release = window.setTimeout(discardPage, until - Date.now());
      }
    }
    front = undefined;
    candidate = undefined;
    void task.destroy().catch(() => {});
    idle = window.setTimeout(() => {
      renderer?.destroy();
      renderer = undefined;
    }, 30_000);
  };
  signal.addEventListener("abort", close, { once: true });
  try {
    const doc = await task.promise;
    if (doc.numPages < 1 || doc.numPages > 12) throw Error();
    return {
      length: doc.numPages,
      takeFirst() {
        if (!candidate) return;
        const ctx = parked?.canvas.getContext("2d");
        if (
          parked &&
          parked.until > Date.now() &&
          candidate.until > Date.now() &&
          displayed?.version === candidate.version &&
          ctx &&
          !ctx.isContextLost?.()
        ) {
          front = parked.canvas;
          front.oncontextlost = null;
          parked = undefined;
        }
        forgetFuji();
        return front;
      },
      async draw(canvas: HTMLCanvasElement, index: number) {
        if (canvas !== front) {
          front = undefined;
          const page = await doc.getPage(index + 1);
          try {
            signal.throwIfAborted();
            const base = page.getViewport({ scale: 1 });
            const viewport = page.getViewport({
              scale: Math.min(
                3200 / base.width,
                3600 / base.height,
                Math.sqrt(8500000 / (base.width * base.height)),
              ),
            });
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            await page.render({ canvas, viewport }).promise;
          } finally {
            page.cleanup();
          }
        }
        if (index === 0 && canvas.isConnected && !signal.aborted)
          front = canvas;
        if (
          candidate &&
          canvas.isConnected &&
          !signal.aborted &&
          candidate.until > Date.now()
        ) {
          displayed = candidate;
          expiry = window.setTimeout(forgetFuji, candidate.until - Date.now());
          candidate = undefined;
        }
      },
    };
  } catch (error) {
    signal.removeEventListener("abort", close);
    if (!signal.aborted) close();
    throw error;
  }
}
