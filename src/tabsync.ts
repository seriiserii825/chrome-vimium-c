// Background half of `Ss` (scrollsync.ts is the page half): remembers which two tabs are paired,
// relays scrolls and clicks between them, and makes one follow the other to a new page.
// Stored per tab id in storage.session, so a pair survives reloads and navigation to other sites.
const PAIRS_KEY = "bs-sync-pairs";
// Wait before following: after a mirrored click the other tab may already be going there by itself
const FOLLOW_DELAY = 250;
// URL changes of a tab this soon after we navigated it are its own redirects, not the user
const DRIVEN_MS = 15000;

// origin: the site the tab was on when paired. Different ones (live / staging) are mapped.
interface Pair { peer: number; origin: string }
type Pairs = Record<number, Pair>;
interface SyncMessage { type?: string; kind?: string; tabId?: number; payload?: unknown }

let cache: Promise<Pairs> | null = null;
const driven = new Map<number, number>();
const followTimers = new Map<number, ReturnType<typeof setTimeout>>();

function getPairs(): Promise<Pairs> {
  cache ??= chrome.storage.session.get(PAIRS_KEY).then((res) => (res[PAIRS_KEY] as Pairs | undefined) ?? {});
  return cache;
}

function sendToTab(tabId: number, kind: string, payload?: unknown): Promise<boolean> {
  return chrome.tabs.sendMessage(tabId, { type: "tabSync", kind, payload }, { frameId: 0 })
    .then((res) => !!(res as { ok?: boolean } | undefined)?.ok, () => false);
}

function originOf(url: string | undefined): string {
  try { return new URL(url ?? "").origin; } catch { return ""; }
}

async function unpair(tabId: number, reason: "stop" | "gone"): Promise<void> {
  const pairs = await getPairs();
  const pair = pairs[tabId];
  if (!pair) return;
  for (const id of [tabId, pair.peer]) {
    delete pairs[id];
    driven.delete(id);
    clearTimeout(followTimers.get(id));
    followTimers.delete(id);
  }
  await chrome.storage.session.set({ [PAIRS_KEY]: pairs });
  await sendToTab(pair.peer, "off", { reason });
}

async function pairTabs(a: number, b: number): Promise<boolean> {
  await unpair(a, "stop");
  await unpair(b, "stop");
  if (!await sendToTab(b, "on")) return false;
  const [tabA, tabB] = await Promise.all([chrome.tabs.get(a), chrome.tabs.get(b)]);
  const pairs = await getPairs();
  pairs[a] = { peer: b, origin: originOf(tabA.url) };
  pairs[b] = { peer: a, origin: originOf(tabB.url) };
  await chrome.storage.session.set({ [PAIRS_KEY]: pairs });
  return true;
}

// Hash-only changes are left alone (scroll spies rewrite it all the time), except hash routers
function pageKey(url: string): string {
  const u = new URL(url);
  return u.origin + u.pathname + u.search + (/^#[/!]/.test(u.hash) ? u.hash : "");
}

async function follow(tabId: number): Promise<void> {
  const pairs = await getPairs();
  const own = pairs[tabId];
  const other = own && pairs[own.peer];
  if (!own || !other) return;
  const [tab, peerTab] = await Promise.all([chrome.tabs.get(tabId), chrome.tabs.get(own.peer)]);
  if (!tab.url || !/^https?:/.test(tab.url)) return;
  const url = new URL(tab.url);
  // WordPress one-time action links (update, delete…): opening them twice would run them twice
  if (url.searchParams.has("_wpnonce")) return;
  const target = url.origin === own.origin && /^https?:/.test(other.origin)
    ? other.origin + url.pathname + url.search + url.hash
    : url.href;
  const current = peerTab.pendingUrl || peerTab.url;
  if (current && originOf(current) && pageKey(current) === pageKey(target)) return;
  clearTimeout(followTimers.get(own.peer));
  driven.set(own.peer, Date.now() + DRIVEN_MS);
  await chrome.tabs.update(own.peer, { url: target });
}

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.url && change.status !== "complete") return;
  void getPairs().then((pairs) => {
    if (!pairs[tabId]) return;
    if (change.url && (driven.get(tabId) ?? 0) < Date.now()) {
      clearTimeout(followTimers.get(tabId));
      followTimers.set(tabId, setTimeout(() => {
        followTimers.delete(tabId);
        follow(tabId).catch(() => { /* one of the tabs was closed meanwhile */ });
      }, FOLLOW_DELAY));
    }
    if (change.status === "complete") driven.delete(tabId);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => { void unpair(tabId, "gone"); });

chrome.runtime.onMessage.addListener((msg: SyncMessage, sender, sendResponse) => {
  const from = sender.tab?.id;
  if (msg.type !== "tabSync" || from === undefined) return;
  if (msg.kind === "state") {
    void getPairs().then((pairs) => sendResponse({ ok: !!pairs[from] }));
  } else if (msg.kind === "start" && msg.tabId !== undefined) {
    pairTabs(from, msg.tabId).then((ok) => sendResponse({ ok }), () => sendResponse({ ok: false }));
  } else if (msg.kind === "stop") {
    void unpair(from, "stop").then(() => sendResponse({ ok: true }));
  } else if (msg.kind === "scroll" || msg.kind === "click") {
    const { kind, payload } = msg;
    void getPairs().then((pairs) => {
      if (pairs[from]) void sendToTab(pairs[from].peer, kind, payload);
    });
    return;
  } else {
    return;
  }
  return true;
});
