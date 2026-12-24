import { isSimulatingClick, simulateClick } from "./hints";
import { showErrorToast, showToast } from "./toast";

// `Ss`: two tabs (usually the same site in windows on two monitors) scroll, click and change page
// together, both ways. This is the page half: it reports scrolls and clicks and repeats the other
// tab's. The pair itself and following to a new page live in the background (tabsync.ts).

// Scroll events this soon after a synced scroll are its echo, not the user's scrolling
const ECHO_MS = 150;
const BADGE_ID = "bs-sync-badge";
const TEXT_INPUTS = "textarea, select, input:not([type=checkbox], [type=radio], [type=button], [type=reset])";

interface ScrollPayload { y: number; height: number; max: number }
interface ClickPayload { path: string; tag: string; text: string; checked?: boolean }
type SyncMessage =
  | { type: "tabSync"; kind: "on" }
  | { type: "tabSync"; kind: "off"; payload: { reason: "stop" | "gone" } }
  | { type: "tabSync"; kind: "scroll"; payload: ScrollPayload }
  | { type: "tabSync"; kind: "click"; payload: ClickPayload };

let active = false;
let appliedAt = -Infinity;
let appliedY = -1;
let applyingClick = false;
const pendingClicks = new Set<Element>();

function setActive(on: boolean): void {
  active = on;
  window.removeEventListener("scroll", onScroll);
  window.removeEventListener("click", onClick, true);
  document.getElementById(BADGE_ID)?.remove();
  if (!on) return;
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("click", onClick, true);
  showBadge();
}

function showBadge(): void {
  const badge = document.createElement("button");
  badge.id = BADGE_ID;
  badge.type = "button";
  badge.textContent = "⇄ Sync on ×";
  badge.title = "Scroll, clicks and pages are synced with another window. Click to stop.";
  badge.addEventListener("mousedown", (e) => e.preventDefault()); // keep the page's focus
  badge.addEventListener("click", (e) => {
    e.stopPropagation();
    stopScrollSync();
  });
  document.documentElement.appendChild(badge);
}

function send(kind: string, data: { tabId?: number; payload?: unknown } = {}, onReply?: (ok: boolean) => void): void {
  const message = { type: "tabSync", kind, ...data };
  try {
    if (onReply) {
      chrome.runtime.sendMessage(message, (reply?: { ok: boolean }) => {
        onReply(!chrome.runtime.lastError && !!reply?.ok);
      });
    } else {
      chrome.runtime.sendMessage(message, () => void chrome.runtime.lastError);
    }
  } catch {
    setActive(false); // the extension was reloaded, this script is orphaned
  }
}

function pageHeight(): number {
  return (document.scrollingElement ?? document.documentElement).scrollHeight;
}

function sendScroll(): void {
  const height = pageHeight();
  const payload: ScrollPayload = { y: window.scrollY, height, max: height - window.innerHeight };
  send("scroll", { payload });
}

function onScroll(): void {
  // While loading, scroll restoration on a half-built page would drag the other window along
  if (document.readyState !== "complete") return;
  if (performance.now() - appliedAt < ECHO_MS || Math.abs(window.scrollY - appliedY) < 1) return;
  appliedY = -1;
  sendScroll();
}

function applyScroll({ y, height, max }: ScrollPayload): void {
  const ownHeight = pageHeight();
  const ownMax = ownHeight - window.innerHeight;
  // Same layout → same pixel; different window width → same share of the page
  const top = Math.abs(height - ownHeight) <= 2 || max <= 0 ? y : (y / max) * ownMax;
  window.scrollTo({ top, behavior: "instant" });
  appliedAt = performance.now();
  appliedY = window.scrollY;
}

function textOf(el: Element): string {
  return (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
}

// CSS path from the nearest ancestor with a unique id
function pathOf(el: Element): string {
  const parts: string[] = [];
  let node: Element | null = el;
  while (node) {
    const id = node.id && `#${CSS.escape(node.id)}`;
    if (id && document.querySelectorAll(id).length === 1) {
      parts.unshift(id);
      break;
    }
    const tag = node.localName;
    let index = 1;
    for (let s = node.previousElementSibling; s; s = s.previousElementSibling) if (s.localName === tag) index++;
    parts.unshift(`${CSS.escape(tag)}:nth-of-type(${index})`);
    node = node.parentElement;
  }
  return parts.join(" > ");
}

// The path must lead to an element with the same text; otherwise the only one with that text.
// No match → no click: a wrong one is worse than none.
function findTarget({ path, tag, text }: ClickPayload): HTMLElement | null {
  const el = document.querySelector(path);
  if (el instanceof HTMLElement && el.localName === tag && textOf(el) === text) return el;
  if (!text) return null;
  const same = Array.from(document.getElementsByTagName(tag)).filter((e) => textOf(e) === text);
  return same.length === 1 && same[0] instanceof HTMLElement ? same[0] : null;
}

function isCheckable(el: Element): el is HTMLInputElement {
  return el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio");
}

// A link that opens a page: the background makes the other tab follow, no click needed there
function isPageLink(link: HTMLAnchorElement): boolean {
  if (!link.href || link.protocol === "javascript:") return false;
  const samePage = link.origin === location.origin && link.pathname === location.pathname && link.search === location.search;
  return !(samePage && link.href.includes("#"));
}

function onClick(e: MouseEvent): void {
  if (applyingClick || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  // Scripts click too (sliders, analytics): only the user's clicks, by mouse or by hint
  if (!e.isTrusted && !isSimulatingClick()) return;
  if (!(e.target instanceof Element) || !document.body?.contains(e.target) || e.target.closest('[id^="bs-"]')) return;

  let el: Element = e.target.closest("a[href], button, summary, input, textarea, select, label, [role=button]") ?? e.target;
  // A label's click is followed by one on its control: both count as one click on the control
  if (el instanceof HTMLLabelElement && el.control) el = el.control;
  const svg = el.closest("svg");
  if (svg?.parentElement) el = svg.parentElement;
  if (pendingClicks.has(el)) return;
  if (el.matches(TEXT_INPUTS) || (el instanceof HTMLElement && el.isContentEditable)) return;
  // Submitting twice would send the form / create the order twice
  if (el instanceof HTMLButtonElement && el.type === "submit" && el.form) return;

  // Described now, before the page's own handlers change it (Open → Close)
  const target = el;
  const payload: ClickPayload = { path: pathOf(target), tag: target.localName, text: textOf(target) };
  pendingClicks.add(target);
  setTimeout(() => {
    pendingClicks.delete(target);
    if (!active) return;
    // defaultPrevented: the page handles the link itself (menu, lightbox, SPA), so repeat the click
    if (target instanceof HTMLAnchorElement && isPageLink(target) && !e.defaultPrevented) return;
    if (isCheckable(target)) payload.checked = target.checked;
    send("click", { payload });
  }, 0);
}

function applyClick(payload: ClickPayload): void {
  const el = findTarget(payload);
  if (!el || (isCheckable(el) && el.checked === payload.checked)) return;
  applyingClick = true;
  try {
    simulateClick(el, true);
  } finally {
    applyingClick = false;
  }
}

/** Turns the sync off in both tabs. Returns false if it was not on. */
export function stopScrollSync(): boolean {
  if (!active) return false;
  setActive(false);
  send("stop");
  showToast("Sync off", "");
  return true;
}

export function startScrollSync(tabId: number): void {
  send("start", { tabId }, (ok) => {
    if (!ok) {
      showErrorToast("Can't sync: the active tab of that window doesn't answer (reload it, or it is a chrome:// page)");
      return;
    }
    setActive(true);
    sendScroll();
  });
}

export function initScrollSync(): void {
  if (window !== window.top) return;
  const restore = (): void => send("state", {}, (ok) => { if (ok !== active) setActive(ok); });
  restore();
  // Back / forward cache: the pair may have changed while this page was frozen
  window.addEventListener("pageshow", (e) => { if (e.persisted) restore(); });

  chrome.runtime.onMessage.addListener((msg: SyncMessage, _sender, sendResponse) => {
    if (msg.type !== "tabSync") return;
    if (msg.kind === "on") {
      setActive(true);
    } else if (msg.kind === "off") {
      setActive(false);
      showToast(msg.payload.reason === "gone" ? "Sync off: the other tab was closed" : "Sync off", "");
    } else if (active) {
      if (msg.kind === "scroll") applyScroll(msg.payload);
      else applyClick(msg.payload);
    }
    sendResponse({ ok: true });
  });
}
