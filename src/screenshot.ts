// Full-page screenshot (Spo one page, Spa / Spm every main menu page, desktop / mobile width): scroll the top frame viewport by viewport, captureVisibleTab
// each step, stitch on an OffscreenCanvas in the service worker, download as JPEG.

// Chrome canvas limit is 32767 px per side; stay below it.
const MAX_CANVAS_PX = 32000;
// captureVisibleTab is rate-limited (MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND = 2).
const CAPTURE_INTERVAL_MS = 550;

// Pauses. `settle`: after "complete" (fonts, sliders, entry animations); `step`: per half-viewport
// step of the pre-scroll pass (starts on-scroll animations and lazy images); `animation`: after each
// scroll before capturing (animations that replay need time to finish).
const DESKTOP_PAUSES = { settle: 1000, step: 200, animation: 800 };
// No animations on mobile and no capture rate limit (chrome.debugger): only lazy images need time.
const MOBILE_PAUSES = { settle: 300, step: 70, animation: 120 };
const pausesFor = (mobile: boolean) => (mobile ? MOBILE_PAUSES : DESKTOP_PAUSES);

const MOBILE_WIDTH = 350;
const MOBILE_HEIGHT = 750;
const MOBILE_SCALE = 2;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface PageInfo { total: number; vh: number; title: string; }

async function run<T, A extends unknown[]>(tabId: number, func: (...args: A) => T, args: A): Promise<T> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func, args });
  return res.result as T;
}

function pagePrepare(): PageInfo {
  const de = document.documentElement;
  const w = window as unknown as Record<string, unknown>;
  w.__bsShot = { x: window.scrollX, y: window.scrollY, behavior: de.style.scrollBehavior };
  de.style.scrollBehavior = "auto";
  return { total: 0, vh: window.innerHeight, title: document.title };
}

function pageHeight(): number {
  return Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
}

function pageScrollTo(y: number): number {
  window.scrollTo(0, y);
  return window.scrollY;
}

// After the first frame: hide fixed/sticky elements so headers don't repeat in every segment.
function pageHideFixed(): void {
  const hidden: [HTMLElement, string][] = [];
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
    const pos = getComputedStyle(el).position;
    if (pos === "fixed" || pos === "sticky") {
      hidden.push([el, el.style.visibility]);
      el.style.setProperty("visibility", "hidden", "important");
    }
  }
  (window as unknown as Record<string, unknown>).__bsShotHidden = hidden;
}

function pageRestore(): void {
  const w = window as unknown as Record<string, unknown>;
  const hidden = (w.__bsShotHidden ?? []) as [HTMLElement, string][];
  for (const [el, v] of hidden) el.style.visibility = v;
  const s = w.__bsShot as { x: number; y: number; behavior: string } | undefined;
  if (s) {
    window.scrollTo(s.x, s.y);
    document.documentElement.style.scrollBehavior = s.behavior;
  }
  delete w.__bsShot;
  delete w.__bsShotHidden;
}

// Progress box in the page; null removes it and waits for a repaint, so it isn't in the screenshot.
// Appended to <html>, not <body>: pageHideFixed must not hide it.
function pageProgress(text: string | null): Promise<void> | void {
  let box = document.getElementById("bs-shot-progress");
  if (text === null) {
    if (!box) return;
    box.remove();
    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      setTimeout(resolve, 200); // no animation frames in a background tab
    });
  }
  if (!box) {
    box = document.createElement("div");
    box.id = "bs-shot-progress";
    Object.assign(box.style, {
      position: "fixed", top: "20px", right: "20px", zIndex: "2147483647", pointerEvents: "none",
      padding: "10px 18px", font: "13px/1.4 monospace", color: "#cdd6f4", background: "#1e1e2e",
      border: "1px solid #313244", borderRadius: "10px", boxShadow: "0 8px 32px rgba(0, 0, 0, 0.6)",
    });
    document.documentElement.appendChild(box);
  }
  box.textContent = text;
}

const showProgress = (tabId: number, text: string | null) => run(tabId, pageProgress, [text]);

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:${blob.type};base64,${btoa(bin)}`;
}

function fileName(title: string, suffix: string): string {
  const name = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);
  return `${name || "page"}${suffix}.jpg`;
}

// Through the native host (native/save_screenshot.py): chrome.downloads opens a save dialog when
// "Ask where to save each file" is on in Chrome. Without the host, falls back to chrome.downloads.
async function saveImage(dataUrl: string, folder: string, name: string): Promise<string> {
  let reply: { ok: boolean; path?: string; error?: string } | null = null;
  try {
    reply = await chrome.runtime.sendNativeMessage("com.bs.vimium_screenshot", {
      action: "save", folder, name, data: dataUrl.slice(dataUrl.indexOf(",") + 1),
    });
  } catch { /* host not installed */ }
  if (reply) {
    if (!reply.ok) throw new Error(reply.error ?? "can't save the file");
    return reply.path?.split("/").pop() ?? name;
  }
  const filename = folder ? `${folder}/${name}` : name;
  await chrome.downloads.download({ url: dataUrl, filename, saveAs: false, conflictAction: "uniquify" });
  return filename;
}

async function waitActive(tabId: number): Promise<void> {
  while (!(await chrome.tabs.get(tabId)).active) await sleep(500);
}

// Scroll to the bottom and back to the top, then return the page height (lazy content included).
async function preScroll(tabId: number, vh: number, label: string, pauses: typeof DESKTOP_PAUSES): Promise<number> {
  let total = await run(tabId, pageHeight, []);
  // Height limit: pages with infinite scroll never end
  for (let y = 0; y < total && y < MAX_CANVAS_PX; y += Math.max(100, vh / 2)) {
    await waitActive(tabId); // animations don't run in a background tab
    await showProgress(tabId, `${label}Scrolling ${Math.round((y / Math.min(total, MAX_CANVAS_PX)) * 100)}%`);
    await run(tabId, pageScrollTo, [y]);
    await sleep(pauses.step);
    total = await run(tabId, pageHeight, []);
  }
  await sleep(pauses.animation);
  await run(tabId, pageScrollTo, [0]);
  return run(tabId, pageHeight, []);
}

// Mobile width goes through chrome.debugger: a real Chrome window can't be narrower than ~500px.
async function setMobileSize(tabId: number, deviceScaleFactor: number): Promise<void> {
  // mobile: false keeps the layout at exactly MOBILE_WIDTH; `true` zooms out pages that overflow
  await chrome.debugger.sendCommand({ tabId }, "Emulation.setDeviceMetricsOverride", {
    width: MOBILE_WIDTH, height: MOBILE_HEIGHT, deviceScaleFactor, mobile: false,
  });
}

async function captureMobile(tabId: number): Promise<string> {
  const res = await chrome.debugger.sendCommand({ tabId }, "Page.captureScreenshot", { format: "png" });
  return `data:image/png;base64,${(res as { data: string }).data}`;
}

// captureVisibleTab takes whatever tab is active, so if the user switched away, wait until
// our tab is active again. Rejects when the tab is closed.
async function captureWhenActive(tabId: number, windowId: number, mobile: boolean): Promise<string> {
  for (;;) {
    await waitActive(tabId);
    await showProgress(tabId, null);
    const dataUrl = mobile
      ? await captureMobile(tabId)
      : await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
    if ((await chrome.tabs.get(tabId)).active) return dataUrl;
    await sleep(CAPTURE_INTERVAL_MS);
  }
}

// `folder`: subfolder of the Downloads folder; `label`: prefix of the progress text;
// `mobile`: the tab is already attached and emulated (see capturePages).
export async function captureFullPage(tabId: number, windowId: number, folder = "", label = "", mobile = false): Promise<{ ok: boolean; file?: string; truncated?: boolean; error?: string }> {
  let prepared = false;
  try {
    const pauses = pausesFor(mobile);
    const info = await run(tabId, pagePrepare, []);
    prepared = true;
    info.total = await preScroll(tabId, info.vh, label, pauses);
    // Too long for the canvas at double density
    if (mobile && info.total * MOBILE_SCALE > MAX_CANVAS_PX) await setMobileSize(tabId, 1);

    let canvas: OffscreenCanvas | null = null;
    let ctx: OffscreenCanvasRenderingContext2D | null = null;
    let scale = 1;
    let height = 0;
    let truncated = false;
    let lastCapture = 0;

    for (let y = 0, i = 0; y < info.total; y += info.vh, i++) {
      const actualY = await run(tabId, pageScrollTo, [y]);
      if (i === 1) await run(tabId, pageHideFixed, []);
      await showProgress(tabId, `${label}Screenshot ${i + 1}/${Math.ceil(info.total / info.vh)}`);
      const wait = mobile ? pauses.animation : Math.max(pauses.animation, CAPTURE_INTERVAL_MS - (Date.now() - lastCapture));
      await sleep(wait);
      const dataUrl = await captureWhenActive(tabId, windowId, mobile);
      lastCapture = Date.now();
      const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());

      if (!canvas) {
        scale = bmp.height / info.vh;
        height = Math.round(info.total * scale);
        if (height > MAX_CANVAS_PX) { height = MAX_CANVAS_PX; truncated = true; }
        canvas = new OffscreenCanvas(bmp.width, height);
        ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      const top = Math.round(actualY * scale);
      const bmpH = bmp.height;
      ctx!.drawImage(bmp, 0, top);
      bmp.close();
      if (top + bmpH >= height) break;
      if (actualY + info.vh >= info.total) break;
    }

    await run(tabId, pageRestore, []);
    prepared = false;
    await showProgress(tabId, `${label}Saving…`);

    const blob = await canvas!.convertToBlob({ type: "image/jpeg", quality: 0.92 });
    const file = await saveImage(await blobToDataUrl(blob), folder, fileName(info.title, mobile ? " (mobile)" : ""));
    await showProgress(tabId, null).catch(() => {});
    return { ok: true, file, truncated };
  } catch (err) {
    if (prepared) await run(tabId, pageRestore, []).catch(() => {});
    await showProgress(tabId, null).catch(() => {});
    return { ok: false, error: String(err instanceof Error ? err.message : err) };
  }
}

const LOAD_TIMEOUT_MS = 30000;

async function waitLoaded(tabId: number, label: string, settleMs: number): Promise<void> {
  const deadline = Date.now() + LOAD_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete" && !tab.pendingUrl && tab.url && tab.url !== "about:blank") break;
    await sleep(200);
  }
  await showProgress(tabId, `${label}Loading…`);
  await sleep(settleMs);
}

let capturingPages = false;

// The size must be emulated before the site loads, so the tab starts blank.
async function openMobile(tabId: number, url: string): Promise<void> {
  await chrome.debugger.attach({ tabId }, "1.3");
  await setMobileSize(tabId, MOBILE_SCALE);
  await chrome.debugger.sendCommand({ tabId }, "Emulation.setScrollbarsHidden", { hidden: true });
  await chrome.tabs.update(tabId, { url });
}

// Spa / Spm: open each URL in a temporary active tab, screenshot it into Downloads/<host>/, close it.
// Closing the temporary tab (Spm: or Cancel in Chrome's debugging bar) cancels the rest. Returns the text of the final toast.
export async function capturePages(sender: chrome.tabs.Tab, urls: string[], mobile = false): Promise<string> {
  if (capturingPages) return "Screenshots are already running";
  capturingPages = true;
  try {
    const folder = new URL(sender.url ?? urls[0]).hostname.replace(/^www\./, "");
    const failed: string[] = [];
    let saved = 0;
    let cut = 0;
    let cancelled = false;
    for (const [i, url] of urls.entries()) {
      const label = `Page ${i + 1}/${urls.length} · `;
      const tab = await chrome.tabs.create({ url: mobile ? "about:blank" : url, active: true, windowId: sender.windowId, index: sender.index + 1, openerTabId: sender.id });
      const tabId = tab.id!;
      const res = await (mobile ? openMobile(tabId, url) : Promise.resolve())
        .then(() => waitLoaded(tabId, label, pausesFor(mobile).settle))
        .then(() => captureFullPage(tabId, sender.windowId, folder, label, mobile))
        .catch((err) => ({ ok: false, truncated: false, error: String(err) }));
      if (res.ok) {
        saved++;
        if (res.truncated) cut++;
      } else if (await chrome.tabs.get(tabId).then(() => false, () => true)) {
        cancelled = true;
        break;
      } else if (/debugger is not attached|detached/i.test(res.error ?? "")) {
        cancelled = true;
        await chrome.tabs.remove(tabId).catch(() => {});
        break;
      } else {
        failed.push(`${new URL(url).pathname} (${res.error})`);
      }
      await chrome.tabs.remove(tabId).catch(() => {});
    }
    let text = `${cancelled ? "Cancelled. " : ""}Saved ${saved}/${urls.length} pages → ~/Downloads/${folder}/`;
    if (cut) text += `\n${cut} cut at ${MAX_CANVAS_PX}px`;
    if (failed.length) text += `\nFailed:\n${failed.join("\n")}`;
    return text;
  } catch (err) {
    return `Screenshots failed: ${err instanceof Error ? err.message : err}`;
  } finally {
    capturingPages = false;
  }
}
