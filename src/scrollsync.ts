import { showErrorToast, showToast } from "./toast";

// `Ss`: two tabs (usually the same page in windows on two monitors) scroll together, both ways.
// Each tab keeps only its peer's tab id; background relays the messages. The id is in
// sessionStorage, so the pair survives a reload and navigation inside the same site.
const PEER_KEY = "bs-scroll-sync";
// Scroll events this soon after a synced scroll are its echo, not the user's scrolling
const ECHO_MS = 150;

type SyncKind = "start" | "scroll" | "stop";
interface SyncPayload { kind: SyncKind; y: number; height: number; max: number }
interface SyncReply { ok: boolean; retry?: boolean }

let peer: number | null = null;
let appliedAt = -Infinity;
let appliedY = -1;

function setPeer(id: number | null): void {
  peer = id;
  try {
    if (id === null) sessionStorage.removeItem(PEER_KEY);
    else sessionStorage.setItem(PEER_KEY, String(id));
  } catch { /* storage blocked: the pair just won't survive a reload */ }
  window.removeEventListener("scroll", onScroll);
  if (id !== null) window.addEventListener("scroll", onScroll, { passive: true });
}

function pageHeight(): number {
  return (document.scrollingElement ?? document.documentElement).scrollHeight;
}

function send(tabId: number, kind: SyncKind, onReply?: (reply: SyncReply) => void): void {
  const height = pageHeight();
  const payload: SyncPayload = { kind, y: window.scrollY, height, max: height - window.innerHeight };
  try {
    chrome.runtime.sendMessage({ type: "scrollSync", tabId, payload }, (reply?: SyncReply) => {
      onReply?.(chrome.runtime.lastError || !reply ? { ok: false, retry: true } : reply);
    });
  } catch {
    setPeer(null); // the extension was reloaded, this script is orphaned
  }
}

function onScroll(): void {
  // While loading, scroll restoration on a half-built page would drag the other window along
  if (peer === null || document.readyState !== "complete") return;
  if (performance.now() - appliedAt < ECHO_MS || Math.abs(window.scrollY - appliedY) < 1) return;
  appliedY = -1;
  const id = peer;
  send(id, "scroll", (reply) => {
    // retry: the other tab is only loading. Otherwise it is closed, or not paired with this one.
    if (reply.ok || reply.retry || peer !== id) return;
    setPeer(null);
    showToast("Scroll sync off: the other tab is gone", "");
  });
}

function applyScroll({ y, height, max }: SyncPayload): void {
  const ownHeight = pageHeight();
  const ownMax = ownHeight - window.innerHeight;
  // Same layout → same pixel; different window width → same share of the page
  const top = Math.abs(height - ownHeight) <= 2 || max <= 0 ? y : (y / max) * ownMax;
  window.scrollTo({ top, behavior: "instant" });
  appliedAt = performance.now();
  appliedY = window.scrollY;
}

/** Turns the sync off in both tabs. Returns false if it was not on. */
export function stopScrollSync(): boolean {
  if (peer === null) return false;
  send(peer, "stop");
  setPeer(null);
  showToast("Scroll sync off", "");
  return true;
}

export function startScrollSync(tabId: number): void {
  send(tabId, "start", (reply) => {
    if (!reply.ok) {
      showErrorToast("Can't sync: the active tab of that window doesn't answer (reload it, or it is a chrome:// page)");
      return;
    }
    setPeer(tabId);
    showToast("Scroll sync on — Ss again to stop", "");
  });
}

export function initScrollSync(): void {
  if (window !== window.top) return;
  try {
    const saved = Number(sessionStorage.getItem(PEER_KEY));
    if (saved) setPeer(saved);
  } catch { /* storage blocked */ }

  chrome.runtime.onMessage.addListener((msg: { type?: string; from?: number; payload?: SyncPayload }, _sender, sendResponse) => {
    if (msg.type !== "scrollSync" || msg.from === undefined || !msg.payload) return;
    if (msg.payload.kind === "start") {
      setPeer(msg.from);
      showToast("Scroll sync on — Ss again to stop", "");
    } else if (peer !== msg.from) {
      sendResponse({ ok: false });
      return;
    } else if (msg.payload.kind === "stop") {
      setPeer(null);
      showToast("Scroll sync off", "");
      sendResponse({ ok: true });
      return;
    }
    applyScroll(msg.payload);
    sendResponse({ ok: true });
  });
}
