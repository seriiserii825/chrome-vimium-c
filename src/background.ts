import { DISABLED_SITES_KEY, hostOf, getDisabledSites, toggleSite } from "./sites";
import { captureFullPage, capturePages } from "./screenshot";

(async () => {
  const res = await chrome.storage.local.get("reloadedToast");
  if (!res.reloadedToast) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  chrome.tabs.reload(tab.id);
})();

chrome.runtime.onMessage.addListener((msg: { type: string; url?: string; urls?: string[]; name?: string; activeIndex?: number; mode?: string; currentTabId?: number; targetWindowId?: number; ratio?: number; tabId?: number; quality?: string; message?: string; since?: string; action?: string; left?: boolean; payload?: Record<string, unknown> }, _sender, sendResponse) => {
  const type = msg.type;

  // An overlay action pressed inside an iframe: run it in the tab's top frame instead.
  if (type === "runInTopFrame" && msg.action && _sender.tab?.id !== undefined) {
    chrome.tabs.sendMessage(_sender.tab.id, { type: "runAction", action: msg.action }, { frameId: 0 }, (res) => {
      sendResponse({ ok: !chrome.runtime.lastError && !!res?.ok });
    });
    return true;
  }

  // `Ss`: relay between two tabs that scroll together (scrollsync.ts holds the state).
  // retry: the tab exists but doesn't answer (still loading).
  if (type === "scrollSync" && msg.tabId !== undefined && _sender.tab?.id !== undefined) {
    const { tabId } = msg;
    chrome.tabs.sendMessage(tabId, { type, from: _sender.tab.id, payload: msg.payload }, { frameId: 0 }, (res) => {
      if (!chrome.runtime.lastError && res) { sendResponse(res); return; }
      chrome.tabs.get(tabId, () => sendResponse({ ok: false, retry: !chrome.runtime.lastError }));
    });
    return true;
  }

  // System (OS) notification, e.g. wp after copying WordPress/PHP versions.
  if (type === "notify" && msg.message) {
    chrome.notifications.create({
      type: "basic",
      iconUrl: chrome.runtime.getURL("icon128.png"),
      title: (msg.payload?.title as string | undefined) ?? "chrome-vimium-c",
      message: msg.message,
    });
    return;
  }

  if (type === "fullScreenshot" && _sender.tab?.id !== undefined) {
    captureFullPage(_sender.tab.id, _sender.tab.windowId).then(sendResponse);
    return true;
  }

  // No sendResponse: the run can take minutes. The result comes back as a toast in the sender's tab.
  if (type === "menuScreenshots" && msg.urls?.length && _sender.tab?.id !== undefined) {
    const { tab } = _sender;
    const tabId = _sender.tab.id;
    void capturePages(tab, msg.urls, msg.mode === "mobile").then(async (text) => {
      await chrome.tabs.update(tabId, { active: true });
      await chrome.tabs.sendMessage(tabId, { type: "pageToast", text }, { frameId: 0 });
    }).catch(() => {});
    return;
  }

  if (type === "searchHistory") {
    chrome.history.search({ text: "", maxResults: 5000, startTime: 0 }, (results) => {
      const items = results
        .sort((a, b) => (b.lastVisitTime ?? 0) - (a.lastVisitTime ?? 0))
        .map((r) => ({ title: r.title || r.url || "", url: r.url || "" }));
      sendResponse({ items });
    });
    return true;
  }

  // Projects backup through the native host (see native/). The host always gets the
  // current bs-projects; Ctrl+E sends backupCheck then backupProjects, Ctrl+I restoreProjects.
  if (type === "backupCheck" || type === "backupProjects" || type === "restoreProjects") {
    chrome.storage.local.get("bs-projects", (res) => {
      const projects = res["bs-projects"] ?? [];
      const payload =
        type === "backupCheck" ? { action: "check", projects, since: msg.since }
        : type === "restoreProjects" ? { action: "restore", projects }
        : { projects, message: msg.message };
      chrome.runtime.sendNativeMessage("com.bs.vimium_projects", payload, (reply) => {
        if (chrome.runtime.lastError) sendResponse({ ok: false, noHost: true, error: "backup host not installed (native/install.sh)" });
        else sendResponse(reply);
      });
    });
    return true;
  }

  // YouTube timecodes backup (native/timecodes_backup.py). The content script owns the
  // data (localStorage on youtube.com) and sends the host payload as is.
  if (type === "timecodesNative" && msg.payload) {
    chrome.runtime.sendNativeMessage("com.bs.vimium_timecodes", msg.payload, (reply) => {
      if (chrome.runtime.lastError) sendResponse({ ok: false, noHost: true, error: "timecodes host not installed (native/install.sh)" });
      else sendResponse(reply);
    });
    return true;
  }

  // WordPress plugin zip from disk for `wai` (native/plugin_zip.py), one chunk per message.
  if (type === "pluginZipNative" && msg.payload) {
    chrome.runtime.sendNativeMessage("com.bs.vimium_plugin_zip", msg.payload, (reply) => {
      if (chrome.runtime.lastError) sendResponse({ ok: false, noHost: true, error: "plugin zip host not installed (native/install.sh)" });
      else sendResponse(reply);
    });
    return true;
  }

  if (type === "getTabs") {
    chrome.tabs.query({ currentWindow: true }, (tabs) => {
      const sorted = tabs.filter(t => t.index !== undefined).sort((a, b) => a.index! - b.index!)
      sendResponse({ tabs: sorted.map(t => ({ id: t.id!, title: t.title || '', url: t.url || '', favIconUrl: t.favIconUrl, active: t.active, pinned: t.pinned })) })
    })
    return true
  }

  // Projects: "replace" makes the window match the project (pinned tabs are kept,
  // tabs already open with a project URL are reused instead of reloaded),
  // "keep" adds the missing ones, "window" opens the project in a new window.
  if (type === "openProject" && msg.urls?.length) {
    sendResponse({ ok: true }); // the popup closes on this, the work below goes on without it
    (async () => {
      const urls = msg.urls!;
      const activeIndex = msg.activeIndex ?? urls.length - 1;
      if (msg.mode === "window") {
        const win = await chrome.windows.create({ url: urls, focused: true });
        const target = win?.tabs?.[activeIndex];
        if (target?.id) await chrome.tabs.update(target.id, { active: true });
        return;
      }
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      const windowId = active.windowId;
      const open = await chrome.tabs.query({ windowId });
      const free = open.filter(t => !t.pinned);
      const pinnedCount = open.length - free.length;
      const ids: number[] = [];
      // Tab id of each project URL by position (missing if it failed to open)
      const idByIndex: (number | undefined)[] = [];
      for (const url of urls) {
        idByIndex.push(undefined);
        const i = free.findIndex(t => (t.url || t.pendingUrl) === url);
        if (i !== -1) {
          ids.push(free[i].id!);
          idByIndex[idByIndex.length - 1] = free[i].id!;
          free.splice(i, 1);
          continue;
        }
        try {
          const tab = await chrome.tabs.create({ windowId, url, active: false });
          ids.push(tab.id!);
          idByIndex[idByIndex.length - 1] = tab.id!;
        } catch {
          // e.g. file:// without access — skip that tab, open the rest
        }
      }
      if (!ids.length) return;
      await chrome.tabs.update(idByIndex[activeIndex] ?? ids[ids.length - 1], { active: true });
      if (msg.mode === "replace") {
        if (free.length) await chrome.tabs.remove(free.map(t => t.id!));
        await chrome.tabs.move(ids, { index: pinnedCount });
      }
    })();
    return;
  }

  if (type === "switchToTab" && msg.tabId !== undefined) {
    chrome.tabs.update(msg.tabId, { active: true })
    return
  }

  if (type === "getCookies" && msg.url) {
    chrome.cookies.getAll({ url: msg.url }, (cookies) => {
      sendResponse({ cookies: cookies.map(c => ({ name: c.name, value: c.value, domain: c.domain, secure: c.secure, path: c.path })) });
    });
    return true;
  }

  if (type === "deleteCookiesRefresh" && msg.url) {
    (async () => {
      const cookies = await chrome.cookies.getAll({ url: msg.url! });
      await Promise.all(cookies.map(c => {
        const cookieUrl = `${c.secure ? 'https' : 'http'}://${c.domain.startsWith('.') ? c.domain.slice(1) : c.domain}${c.path}`;
        return chrome.cookies.remove({ url: cookieUrl, name: c.name });
      }));
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab.id) chrome.tabs.reload(tab.id);
    })();
    return;
  }


  if (type === "getOtherWindowTabs") {
    (async () => {
      const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const allWindows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
      const windows = allWindows
        .filter(w => w.id !== currentTab.windowId)
        .map(w => ({
          id: w.id!,
          tabs: (w.tabs ?? [])
            .sort((a, b) => a.index - b.index)
            .map(t => ({ id: t.id!, title: t.title || '', url: t.url || '', favIconUrl: t.favIconUrl, active: t.active })),
        }));
      sendResponse({ windows });
    })();
    return true;
  }

  if (type === "moveTabToWindowId" && msg.targetWindowId !== undefined) {
    (async () => {
      const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.tabs.move(currentTab.id!, { windowId: msg.targetWindowId!, index: -1 });
      await chrome.tabs.update(currentTab.id!, { active: true });
      await chrome.windows.update(msg.targetWindowId!, { focused: true });
    })();
    return;
  }

  if (type === "moveTabConfirm" && msg.currentTabId !== undefined && msg.targetWindowId !== undefined) {
    (async () => {
      await chrome.tabs.move(msg.currentTabId!, { windowId: msg.targetWindowId!, index: -1 });
      await chrome.tabs.update(msg.currentTabId!, { active: true });
      await chrome.windows.update(msg.targetWindowId!, { focused: true });
    })();
    return;
  }

  if (type === "zoomFitWindow") {
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab.id) return;
      if (msg.ratio !== undefined) {
        const current = await chrome.tabs.getZoom(tab.id);
        chrome.tabs.setZoom(tab.id, current * msg.ratio);
      } else {
        chrome.tabs.setZoom(tab.id, 0);
      }
    })();
    return;
  }

  if (type === "zoomFull") {
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab.id) chrome.tabs.setZoom(tab.id, 1.0);
    })();
    return;
  }

  if (type === "zoomIn" || type === "zoomOut") {
    const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0];
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab.id) return;
      const current = await chrome.tabs.getZoom(tab.id);
      const pct = Math.round(current * 100);
      const idx = ZOOM_STEPS.findIndex(z => Math.round(z * 100) === pct);
      let next: number;
      if (type === "zoomIn") {
        next = idx === -1 ? 1.1 : ZOOM_STEPS[Math.min(idx + 1, ZOOM_STEPS.length - 1)];
      } else {
        next = idx === -1 ? 0.9 : ZOOM_STEPS[Math.max(idx - 1, 0)];
      }
      chrome.tabs.setZoom(tab.id, next);
    })();
    return;
  }

  // `wamdb`: the All-in-One WP Migration secret key from the page's own JS (window.ai1wm_*).
  if (type === "aiowmSecretKey" && _sender.tab?.id !== undefined) {
    chrome.scripting.executeScript({
      target: { tabId: _sender.tab.id, frameIds: [_sender.frameId ?? 0] },
      world: 'MAIN',
      func: () => {
        const w = window as unknown as Record<string, { secret_key?: string } | undefined>;
        for (const name of ['ai1wm_backups', 'ai1wm_import', 'ai1wm_export']) {
          const key = w[name]?.secret_key;
          if (typeof key === 'string' && key) return key;
        }
        return null;
      },
    }).then(r => sendResponse(r?.[0]?.result ?? null), () => sendResponse(null));
    return true;
  }

  if (type === "getYoutubeQualities") {
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab.id) { sendResponse(null); return; }
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        func: () => {
          type YTPlayerGet = { getAvailableQualityLevels(): string[]; getPlaybackQuality(): string } | null;
          const p = document.querySelector('#movie_player') as unknown as YTPlayerGet;
          if (!p?.getAvailableQualityLevels) return null;
          return { levels: p.getAvailableQualityLevels(), current: p.getPlaybackQuality() };
        },
      });
      sendResponse(results?.[0]?.result ?? null);
    })();
    return true;
  }

  if (type === "setYoutubeQuality" && msg.quality) {
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab.id) return;
      const q = msg.quality!;
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        func: (quality: string) => {
          type YTPlayerSet = { setPlaybackQualityRange(min: string, max: string): void } | null;
          const p = document.querySelector('#movie_player') as unknown as YTPlayerSet;
          if (p?.setPlaybackQualityRange) p.setPlaybackQualityRange(quality, quality);
        },
        args: [q],
      });
    })();
    return;
  }

  if (type === "openIncognito") {
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab.url) chrome.windows.create({ url: tab.url, incognito: true });
    })();
    return;
  }

  if (type === "downloadImage" && msg.url) {
    chrome.downloads.download({ url: msg.url });
    return;
  }

  // `Ifd`: first candidate that answers with an image (many sites serve an HTML 404 page).
  if (type === "downloadFavicon" && msg.urls) {
    const EXTENSIONS: Record<string, string> = {
      "image/svg+xml": "svg", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
      "image/avif": "avif", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico",
    };
    (async () => {
      for (const url of msg.urls!) {
        let ext: string;
        try {
          const res = await fetch(url);
          const mime = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
          const urlExt = url.startsWith("data:") ? "" : new URL(url).pathname.match(/\.(svg|png|jpe?g|gif|webp|avif|ico)$/i)?.[1].toLowerCase() ?? "";
          const size = (await res.blob()).size;
          // Some servers send .ico with a generic type: trust the extension unless it is a text page.
          ext = EXTENSIONS[mime] ?? (mime.startsWith("text/") ? "" : urlExt);
          if (!res.ok || !size || !ext) continue;
        } catch {
          continue;
        }
        const filename = `${msg.name ?? "favicon"}.${ext}`;
        await chrome.downloads.download({ url, filename });
        sendResponse({ filename });
        return;
      }
      sendResponse({ error: "not found" });
    })().catch((e: unknown) => sendResponse({ error: e instanceof Error ? e.message : String(e) }));
    return true;
  }

  if (type === "openTab" && msg.url) {
    chrome.tabs.create({ url: msg.url, active: false });
    return;
  }

  if (type === "reloadExtension") {
    const TARGET_NAMES = ["Quick Tabs Project", "Figma Copy — Page Order"];

    const selfReload = () => {
      chrome.storage.local.set({ reloadedToast: true }, () => chrome.runtime.reload());
    };

    chrome.management.getAll((extensions) => {
      const targets = extensions.filter((e) => TARGET_NAMES.includes(e.name) && e.id !== chrome.runtime.id);

      if (targets.length === 0) {
        selfReload();
        return;
      }

      let remaining = targets.length;
      targets.forEach((target) => {
        chrome.management.setEnabled(target.id, false, () => {
          chrome.management.setEnabled(target.id, true, () => {
            if (--remaining === 0) selfReload();
          });
        });
      });
    });
    return;
  }

  if (type === "navigateTo" && msg.url) {
    // left: right next to the sender's tab, on its left (takes its index, pushing it right).
    // Always in the sender's window (not the last focused one): wa/wl probe the site first,
    // and meanwhile the user may have switched to another window. Activated only when the
    // sender tab is still the active one, so it doesn't yank the user from another tab.
    // tabs.create({ active: true }) also shows/raises the window (on Linux the WM then
    // jumps to its desktop), so the tab is created inactive and activated with tabs.update,
    // which only switches the tab inside its window without touching OS focus.
    const sender = _sender.tab;
    void (async () => {
      const fresh = sender?.id !== undefined ? await chrome.tabs.get(sender.id).catch(() => undefined) : undefined;
      const index = msg.left ? fresh?.index ?? sender?.index : undefined;
      const activate = fresh ? fresh.active : true;
      const tab = await chrome.tabs.create({ url: msg.url, active: false, index, windowId: fresh?.windowId ?? sender?.windowId });
      if (activate && tab.id !== undefined) await chrome.tabs.update(tab.id, { active: true });
    })();
    sendResponse({ ok: true });
    return;
  }

  const knownTypes = new Set(["prevTab","nextTab","moveTabRight","moveTabLeft","duplicateTab","newTab","closeTab","restoreTab","reloadTab","reloadTabHard","closeTabsRight","closeTabsOthers"]);
  if (!knownTypes.has(type)) return;

  chrome.tabs.query({ currentWindow: true }, (tabs) => {
    const sorted = tabs
      .filter(t => t.index !== undefined)
      .sort((a, b) => a.index! - b.index!);
    const activeIdx = sorted.findIndex(t => t.active);
    if (activeIdx === -1) return;
    const len = sorted.length;

    if (type === "prevTab" || type === "nextTab") {
      const target = type === "prevTab"
        ? (activeIdx - 1 + len) % len
        : (activeIdx + 1) % len;
      chrome.tabs.update(sorted[target].id!, { active: true });
    } else if (type === "moveTabRight" || type === "moveTabLeft") {
      const delta = type === "moveTabRight" ? 1 : -1;
      const newIndex = Math.max(0, Math.min(len - 1, activeIdx + delta));
      if (newIndex !== activeIdx) {
        chrome.tabs.move(sorted[activeIdx].id!, { index: newIndex });
      }
    } else if (type === "duplicateTab") {
      chrome.tabs.duplicate(sorted[activeIdx].id!);
    } else if (type === "newTab") {
      chrome.tabs.create({});
    } else if (type === "closeTab") {
      chrome.tabs.remove(sorted[activeIdx].id!);
    } else if (type === "restoreTab") {
      chrome.sessions.restore();
    } else if (type === "reloadTab") {
      chrome.tabs.reload(sorted[activeIdx].id!);
    } else if (type === "reloadTabHard") {
      chrome.tabs.reload(sorted[activeIdx].id!, { bypassCache: true });
    } else if (type === "closeTabsRight") {
      const toClose = sorted.slice(activeIdx + 1).map(t => t.id!);
      if (toClose.length) chrome.tabs.remove(toClose);
    } else if (type === "closeTabsOthers") {
      const toClose = sorted.filter((_, i) => i !== activeIdx).map(t => t.id!);
      if (toClose.length) chrome.tabs.remove(toClose);
    }
  });
});

// ── Per-site on/off (sites.ts) ─────────────────────────────────────────────
// The content script stops handling keys on disabled hosts, so turning a site back on
// also works from the toolbar icon's context menu (the page itself only listens to Alt+\).
// The icon shows an "OFF" badge on tabs of disabled sites.
const SITE_MENU_ID = "bs-toggle-site";

async function updateSiteUi(tab: chrome.tabs.Tab | undefined): Promise<void> {
  if (tab?.id === undefined) return;
  const host = hostOf(tab.url);
  const disabled = !!host && (await getDisabledSites()).includes(host);
  chrome.action.setBadgeText({ tabId: tab.id, text: disabled ? "OFF" : "" });
  chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#f38ba8" });
  if (tab.active) {
    chrome.contextMenus.update(SITE_MENU_ID, {
      title: host ? `${disabled ? "Enable" : "Disable"} Vimium on ${host}` : "Vimium: not available on this page",
      enabled: !!host,
    }, () => void chrome.runtime.lastError);
  }
}

async function toggleActiveTabSite(tab?: chrome.tabs.Tab): Promise<void> {
  const target = tab ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  const host = hostOf(target?.url);
  if (host) await toggleSite(host);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: SITE_MENU_ID, title: "Disable Vimium on this site", contexts: ["action"] }, () => void chrome.runtime.lastError);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === SITE_MENU_ID) void toggleActiveTabSite(tab);
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId, (tab) => { if (!chrome.runtime.lastError) void updateSiteUi(tab); });
});

chrome.tabs.onUpdated.addListener((_tabId, change, tab) => {
  if (change.url || change.status === "loading") void updateSiteUi(tab);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[DISABLED_SITES_KEY]) return;
  chrome.tabs.query({}, (tabs) => tabs.forEach((t) => void updateSiteUi(t)));
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  chrome.tabs.query({ active: true, windowId }, ([tab]) => void updateSiteUi(tab));
});
