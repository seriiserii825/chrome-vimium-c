import "./hints.css";
import "./help.css";
import "./prompt.css";
import "./whichkey.css";
import "./cookieconfirm.css";
import "./imageinfo.css";
import "./blocksize.css";
import "./imagelist.css";
import "./seoinfo.css";
import "./seoheadings.css";
import "./seorel.css";
import "./fontlist.css";
import "./colorlist.css";
import "./classnames.css";
import "./cf7ids.css";
import "./linkhrefs.css";
import "./tabswitcher.css";
import "./timecode.css";
import "./choice.css";
import "./historysearch.css";
import "./findinpage.css";
import "./projects.css";
import "./scrollsync.css";
import { beginHints, typeHint, endHints, unhoverLast, HintSession } from "./hints";
import { beginTabSwitch, typeTabSwitch, endTabSwitch, TabSwitchSession, beginWindowPick, typeWindowPick, endWindowPick, WindowPickSession, WindowInfo } from "./tabswitcher";
import { showHelp, hideHelp, isHelpVisible } from "./help";
import { showPrompt, hidePrompt, isPromptVisible } from "./prompt";
import { showWhichKey, hideWhichKey, isWhichKeyVisible } from "./whichkey";
import { showCookieConfirm, hideCookieConfirm, isCookieConfirmVisible } from "./cookieconfirm";
import { hideImageInfo, isImageInfoVisible } from "./imageinfo";
import { hideBlockSize, isBlockSizeVisible } from "./blocksize";
import { showImageList, isImageListVisible } from "./imagelist";
import { showSeoInfo, hideSeoInfo, isSeoInfoVisible } from "./seoinfo";
import { showSeoHeadings, hideSeoHeadings, isSeoHeadingsVisible } from "./seoheadings";
import { showSeoRelLinks, showSeoBlankLinks, hideSeoRelLinks, isSeoRelLinksVisible } from "./seorel";
import { showFontList, hideFontList, isFontListVisible } from "./fontlist";
import { showColorList, isColorListVisible } from "./colorlist";
import { startColorPick, stopColorPick, isColorPickActive } from "./colorpick";
import { startTextStylePick } from "./textstyles";
import { downloadFavicon } from "./favicon";
import { getMainMenuUrls } from "./mainmenu";
import { showClassNames, hideClassNames, isClassNamesVisible } from "./classnames";
import { showCf7Ids, hideCf7Ids, isCf7IdsVisible } from "./cf7ids";
import { showLinkHrefs, hideLinkHrefs, isLinkHrefsVisible } from "./linkhrefs";
import { showTimecode, hideTimecode, isTimecodeVisible, saveCurrentTimecode, goToTime, exportTimecodes, importTimecodes, startTimecodeWatcher } from "./timecode";
import { showHistorySearch, hideHistorySearch, isHistorySearchVisible, HistoryEntry } from "./historysearch";
import { showFind, hideFind, isFindVisible } from "./findinpage";
import { showProjects, isProjectsVisible } from "./projects";
import { applyBestQuality } from "./videoquality";
import { physicalKey } from "./keycode";
import { showProgressToast, showErrorToast, showToast } from "./toast";
import { showWpPhp, hideWpPhp, isWpPhpVisible, wpAdminUrl } from "./wpphp";
import { showWpCache, hideWpCache, refreshWpCache, isWpCacheVisible } from "./wpcache";
import { showWpSmtp, hideWpSmtp, isWpSmtpVisible, installFromWpSmtp } from "./wpsmtp";
import { toggleWpMigration, resumeWpMigration } from "./wpmigration";
import { deleteFluentSmtp, resumeFluentSmtpDelete } from "./wpfluentdelete";
import { uploadWpPlugin, resumeWpNewPlugin } from "./wpnewplugin";
import { installWpSecurity, WP_SECURITY_PHP } from "./wpsecurity";
import { installWpZipPlugin, resumeWpZipPlugin, ATF_EMAIL_ZIP, AIOWM_ZIP } from "./wpinstallzip";
import { makeWpBackup, resumeWpBackup } from "./wpbackup";
import { copyWpBackupLink, resumeWpBackupLink } from "./wpbackuplink";
import { deleteOldWpBackups, resumeWpBackupDelete } from "./wpbackupdelete";
import { findInAccess, resumeAccessSearch } from "./accesssearch";
import { fillDigitalPlugins, fillDigitalWp } from "./digital";
import { blockWpLoginUpdates, enableWpLoginUpdates } from "./wpblockupdates";
import { updateWpPlugins, resumeWpUpdatePlugins } from "./wpupdateplugins";
import { updateWpCore, updateWpTranslations, resumeWpUpdateCore } from "./wpupdatecore";
import { validateWpForms, resumeWpValidateForms } from "./wpvalidateforms";
import { editWpFormMail, resumeWpFormMail } from "./wpformmail";
import { disableWpUserBar, resumeWpUserBar } from "./wpuserbar";
import { installFileManager, resumeFileManagerInstall, deleteFileManager, resumeFileManagerDelete } from "./wpfilemanager";
import { writeText, readText } from "./clipboard";
import { DISABLED_SITES_KEY, hostOf, getDisabledSites, toggleSite } from "./sites";
import { startScroll, stopScroll, scrollToTop, scrollToBottom, saveScrollPos, goScrollPos, clearScrollTarget } from "./scroll";
import { initScrollSync, startScrollSync, stopScrollSync } from "./scrollsync";
import { fillFields, fillFieldsProva } from "./fillfields";
import { closeUpdateSites, initUpdateSites, markUpdateStep, toggleUpdateSites } from "./updatesites";
import mappings from "../maps.csv";
import projectsMappings from "../projects-map.csv";

let session: HintSession | null = null;
let tabSession: TabSwitchSession | null = null;
let winSession: WindowPickSession | null = null;
let onWindowPicked: (win: WindowInfo) => void = () => {};

type Action =
  | "followLink"
  | "followLinkNewTab"
  | "scrollDown"
  | "scrollUp"
  | "slowScrollDown"
  | "slowScrollUp"
  | "scrollToTop"
  | "scrollToBottom"
  | "saveScrollPos"
  | "goScrollPos"
  | "goUpUrl"
  | "goRootUrl"
  | "openRootUrlNewTab"
  | "goExtensions"
  | "goExtensionShortcuts"
  | "goDownloads"
  | "goWpAdmin"
  | "goAdminLogin"
  | "goAdminLoginProgress"
  | "showWpPhp"
  | "showWpCache"
  | "showWpSmtp"
  | "toggleWpMigration"
  | "copyWpThemeName"
  | "uploadWpPlugin"
  | "installWpZipPlugin"
  | "installWpSecurity"
  | "installWpMigrationZip"
  | "makeWpBackup"
  | "copyWpBackupLink"
  | "deleteOldWpBackups"
  | "goAtfEmailSettings"
  | "goFluentSmtp"
  | "goWpUpdatesPlugins"
  | "deleteFluentSmtp"
  | "findInAccess"
  | "fillDigitalPlugins"
  | "fillDigitalWp"
  | "showCf7FormId"
  | "showCf7Ids"
  | "blockWpLoginUpdates"
  | "enableWpLoginUpdates"
  | "updateWpPlugins"
  | "updateWpCore"
  | "updateWpTranslations"
  | "updateSites"
  | "closeUpdateSites"
  | "validateWpForms"
  | "editWpFormMail"
  | "disableWpUserBar"
  | "installFileManager"
  | "deleteFileManager"
  | "yankPageId"
  | "historyBack"
  | "historyForward"
  | "prevTab"
  | "nextTab"
  | "moveTabRight"
  | "moveTabLeft"
  | "duplicateTab"
  | "newTab"
  | "openClipboardUrl"
  | "yankUrlDomainName"
  | "closeTab"
  | "restoreTab"
  | "reloadTab"
  | "reloadTabHard"
  | "closeTabsRight"
  | "closeTabsOthers"
  | "showProjects"
  | "saveProject"
  | "yankText"
  | "copyInnerHtml"
  | "copyOuterHtml"
  | "yankLinkUrl"
  | "yankElementId"
  | "yankInputText"
  | "yankGoogleMapsUrl"
  | "openGoogleMapsUrl"
  | "yankMultiText"
  | "yankMultiInputText"
  | "copyInputName"
  | "copyMultiInputName"
  | "fillFields"
  | "fillFieldsProva"
  | "yankMultiLinkUrl"
  | "yankRangeText"
  | "yankRangeLinkUrl"
  | "openMultiLinks"
  | "followMultiClick"
  | "followMultiClickAny"
  | "hoverElement"
  | "showHelp"
  | "editUrlCurrentTab"
  | "editUrlNewTab"
  | "yankUrl"
  | "yankUrlPath"
  | "yankUrlDomain"
  | "downloadImage"
  | "downloadFavicon"
  | "copyImage"
  | "copySvg"
  | "scrollBlock"
  | "syncScroll"
  | "blockSize"
  | "openImage"
  | "openIncognito"
  | "moveTabToWindow"
  | "deleteCookiesRefresh"
  | "imageInfo"
  | "imageList"
  | "copyImagePath"
  | "copyImageName"
  | "copyImageBasename"
  | "copyTableColumn"
  | "copyTableMultiColumn"
  | "pasteTableColumn"
  | "showSeoInfo"
  | "showSeoHeadings"
  | "showSeoRelLinks"
  | "showFonts"
  | "showColors"
  | "pickColor"
  | "copyTextStyles"
  | "showClassNames"
  | "showLinkHref"
  | "showLinkHrefs"
  | "fullScreenshot"
  | "menuScreenshots"
  | "menuScreenshotsMobile"
  | "showSeoBlankLinks"
  | "inputEdit"
  | "inputClearEdit"
  | "inputEditStart"
  | "inputPaste"
  | "zoomFitWindow"
  | "zoomFull"
  | "zoomIn"
  | "zoomOut"
  | "followFormControl"
  | "goToTab"
  | "seekTimecode"
  | "saveTimecode"
  | "goToTime"
  | "exportTimecodes"
  | "importTimecodes"
  | "speedUp"
  | "speedDown"
  | "seekBack"
  | "seekForward"
  | "videoQuality"
  | "videoFullscreen"
  | "openVideoNewTab"
  | "yankVideoUrl"
  | "showHistory"
  | "findInPage"
  | "findInFields"
  | "reloadExtension"
  | "toggleSite";

function extractPostIdFromBodyClass(): string | null {
  const bodyClass = document.body.className || "";

  const postIdMatch = bodyClass.match(/\bpostid-(\d+)\b/);
  if (postIdMatch) return postIdMatch[1];

  const pageIdMatch = bodyClass.match(/\bpage-id-(\d+)\b/);
  if (pageIdMatch) return pageIdMatch[1];

  const editLink = document.querySelector<HTMLAnchorElement>("#wp-admin-bar-edit a");
  if (editLink) {
    const hrefMatch = editLink.href.match(/[?&]post=(\d+)/);
    if (hrefMatch) return hrefMatch[1];
  }

  return null;
}

function extractPostIdFromUrl(): string | null {
  const urlMatch = window.location.href.match(/[?&]post=(\d+)\b/);
  if (urlMatch) return urlMatch[1];
  return null;
}

function extractWpPostId(): string | null {
  return extractPostIdFromBodyClass() ?? extractPostIdFromUrl();
}

function extractWpThemeName(): string | null {
  const elements = document.querySelectorAll<HTMLLinkElement | HTMLScriptElement | HTMLImageElement>(
    "link[href*='/wp-content/themes/'], script[src*='/wp-content/themes/'], img[src*='/wp-content/themes/']",
  );
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    const url = (el as HTMLLinkElement).href || (el as HTMLScriptElement | HTMLImageElement).src;
    const match = url.match(/\/wp-content\/themes\/([^/]+)\//);
    if (match) return match[1];
  }
  return null;
}

// Injected at build time from ADMIN_PATHS in .env (see vite.config.ts)
const ADMIN_PATHS: string[] = __ADMIN_PATHS__;

// Probes an admin path; returns the URL of the WordPress login form it leads to, or null.
// Status codes can't be trusted (themes serve soft 404 pages with 200, WordPress redirects
// unknown paths), so the response body must contain the login form. Redirects are followed:
// /wp-admin → wp-login.php yields the final wp-login.php URL.
// Slow shared hosts serve the parallel probes almost one by one (6 probes ≈ 6s), so the
// timeout must be generous; the caller aborts the rest via `signal` once it has an answer.
// `report` receives a short outcome for the progress toast.
async function probeAdminLogin(
  url: string, signal: AbortSignal, report: (status: string) => void,
): Promise<string | null> {
  try {
    const res = await fetch(url, {
      cache: "no-store", credentials: "omit", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    if (!res.ok) { report(`✗ ${res.status}`); return null; }
    const html = await res.text();
    if (!/name=["']pwd["']/.test(html)) { report("✗ no login form"); return null; }
    const final = new URL(res.url);
    report("✓ login form");
    return final.origin + final.pathname;
  } catch (err) {
    report(err instanceof DOMException && err.name === "TimeoutError" ? "✗ timeout" : "✗ failed");
    return null;
  }
}

// Clipboard text as an http(s) URL; bare domains like "example.com/path" get https://.
function clipboardUrl(text: string): string | null {
  const value = text.trim();
  if (!value || /\s/.test(value)) return null;
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.hostname !== "localhost" && !url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

async function openClipboardUrl(): Promise<void> {
  let text: string;
  try {
    text = await readText();
  } catch {
    showErrorToast("Can't read clipboard", "");
    return;
  }
  const url = clipboardUrl(text);
  if (!url) { showErrorToast("Clipboard is not a URL", ""); return; }
  chrome.runtime.sendMessage({ type: "navigateTo", url });
}

// WordPress install root URL without trailing slash. On localhost the site often lives in a
// subdirectory (http://localhost/site), so admin paths must be appended to it, not to the origin.
function wpBaseUrl(): string {
  const { origin } = window.location;
  const urls = Array.from(document.querySelectorAll<HTMLElement>(
    "link[href*='/wp-content/'], script[src*='/wp-content/'], img[src*='/wp-content/'], " +
    "link[href*='/wp-includes/'], script[src*='/wp-includes/'], link[href*='/wp-json'], " +
    "#wpadminbar a[href], a[href*='/wp-admin/']",
  ), (el) => (el as HTMLLinkElement).href || (el as HTMLScriptElement).src);
  for (const raw of urls) {
    try {
      const url = new URL(raw, window.location.href);
      if (url.origin !== origin) continue;
      const m = url.pathname.match(/^(.*?)\/(wp-content|wp-includes|wp-admin|wp-json)(?:\/|$)/);
      if (!m) continue;
      // WPML/Polylang put REST links under the language (/en/wp-json/) — that's not the install root
      const dir = m[2] === "wp-json" ? m[1].replace(/\/[a-z]{2}(?:[-_][a-z]{2,4})?$/i, "") : m[1];
      return origin + dir;
    } catch { /* ignore malformed URL */ }
  }
  return origin;
}

// Language segment right after the site base in the current URL: "/en", "/fr", "/pt-br", or "".
function langPrefix(base: string): string {
  const { href } = window.location;
  const rest = href.startsWith(base) ? href.slice(base.length) : window.location.pathname;
  const m = rest.match(/^\/([a-z]{2}(?:[-_][a-z]{2,4})?)(?=[/?#]|$)/i);
  return m ? `/${m[1]}` : "";
}

// First admin login path (from ADMIN_PATHS) that serves a login form; falls back to wp-login.php.
// `showProgress` shows a live list of the probed paths with their status (wg).
async function findAdminLoginUrl(showProgress = false): Promise<string> {
  const base = wpBaseUrl();
  // The first path is the most used one, so it is probed alone (the other probes would slow it
  // down on slow hosts). Only if it fails the rest are probed in parallel, still in priority
  // order: pick the highest-priority path that works, once all higher ones are known not to
  // Multilingual sites (WPML/Polylang) may serve the login only under the language prefix
  // (/en/gestione), so each path is also probed as base + /<lang> + path, right after the plain one
  const lang = langPrefix(base);
  // Trailing slash: without it WordPress answers with a redirect to the same path + "/", and on
  // slow hosts (2–3 s per PHP request) that doubles the wait. Files (wp-login.php) stay as is.
  const paths = ADMIN_PATHS.map((path) => /\/$|\.\w+$|[?#]/.test(path) ? path : `${path}/`);
  const urls = paths.flatMap((path) => lang ? [base + path, base + lang + path] : [base + path]);
  const firstCount = lang ? 2 : 1; // the first path's URLs: plain + under the language prefix
  const ctrl = new AbortController();
  // Live list of the probed paths with their status and the elapsed time
  const statuses: string[] = urls.map((_, i) => i < firstCount ? "… checking" : "· waiting");
  const started = Date.now();
  const render = (): string => {
    const paths = urls.map((url) => new URL(url).pathname);
    const width = Math.max(...paths.map((path) => path.length));
    const seconds = Math.floor((Date.now() - started) / 1000);
    const lines = paths.map((path, i) => `${path.padEnd(width)}  ${statuses[i]}`);
    return [`Looking for admin login… ${seconds}s`, ...lines].join("\n");
  };
  const progress = showProgress ? showProgressToast(render()) : null;
  const timer = progress ? setInterval(() => progress.update(render()), 500) : undefined;
  const probe = (url: string, i: number): Promise<string | null> => {
    const report = (status: string): void => {
      statuses[i] = status;
      progress?.update(render());
    };
    report("… checking");
    return probeAdminLogin(url, ctrl.signal, report);
  };
  try {
    for (const [from, to] of [[0, firstCount], [firstCount, urls.length]]) {
      const checks = urls.slice(from, to).map((url, i) => probe(url, from + i));
      for (const check of checks) {
        const found = await check;
        if (!found) continue;
        if (showProgress) showToast(new URL(found).pathname, "Opening ");
        return found;
      }
    }
    const fallback = `${base}/wp-login.php`;
    if (showProgress) showToast(new URL(fallback).pathname, "Login form not found, opening ");
    return fallback;
  } finally {
    clearInterval(timer);
    progress?.close();
    ctrl.abort(); // lower-priority probes still running are no longer needed
  }
}

async function goAdminLogin(showProgress = false): Promise<void> {
  if (!showProgress) showToast("Looking for admin…", "");
  const url = await findAdminLoginUrl(showProgress);
  chrome.runtime.sendMessage({ type: "navigateTo", url, left: true });
}

// Opens the post editor in a new tab on the left. When the user is not signed in,
// the editor URL is not usable (the admin path may 404 or redirect), so the admin
// login page is opened with redirect_to=<editor>: after sign-in WordPress lands on the editor.
async function goWpPostEdit(): Promise<void> {
  const postId = extractWpPostId();
  if (!postId) { showErrorToast("WP post id not found", ""); return; }
  const editUrl = wpAdminUrl(document, window.location.href, `post.php?post=${postId}&action=edit`).href;
  showToast("Checking WP login…", "");
  let loggedIn = false;
  try {
    const res = await fetch(editUrl, {
      credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(4000),
    });
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const onLogin = new URL(res.url).pathname.endsWith("/wp-login.php") || !!doc.querySelector("#loginform");
    loggedIn = res.ok && !onLogin;
  } catch {
    // Unknown (network error or timeout): the login page with redirect_to is safe either way
  }
  const target = loggedIn
    ? editUrl
    : `${await findAdminLoginUrl()}?redirect_to=${encodeURIComponent(editUrl)}`;
  chrome.runtime.sendMessage({ type: "navigateTo", url: target, left: true });
}

function startMenuScreenshots(mode: "desktop" | "mobile"): void {
  const urls = getMainMenuUrls();
  if (urls.length === 0) { showErrorToast("No main menu links found (main-menu / js-main-menu)", ""); return; }
  chrome.runtime.sendMessage({ type: "menuScreenshots", urls, mode });
}

// A result of false (or a promise of it) means the action did not start (see runAction).
// `wamcdl`: hints on the All-in-One WP Migration backups (after the page is ready).
function startBackupLinkHints(): void {
  if (session) endHints(session);
  session = beginHints("wb");
  if (!session) showToast("No backups", "");
}

const actions: Record<Action, () => unknown> = {
  followLink: () => {
    session = beginHints("f", currentCount);
  },
  followFormControl: () => {
    session = beginHints("c");
  },
  followLinkNewTab: () => {
    session = beginHints("F");
  },
  yankText: () => {
    session = beginHints("y");
  },
  copyInnerHtml: () => {
    session = beginHints("hci");
    if (!session) showToast("No BEM / kebab-case classes found", "");
  },
  copyOuterHtml: () => {
    session = beginHints("hco");
    if (!session) showToast("No BEM / kebab-case classes found", "");
  },
  yankLinkUrl: () => {
    session = beginHints("yl");
  },
  yankElementId: () => {
    session = beginHints("yh");
  },
  yankInputText: () => {
    session = beginHints("yi");
  },
  yankGoogleMapsUrl: () => {
    session = beginHints("ygc");
  },
  openGoogleMapsUrl: () => {
    session = beginHints("ygo");
  },
  yankMultiText: () => {
    session = beginHints("ym");
  },
  yankMultiInputText: () => {
    session = beginHints("ymi");
  },
  copyInputName: () => {
    session = beginHints("inc");
  },
  copyMultiInputName: () => {
    session = beginHints("inmc");
  },
  fillFields,
  fillFieldsProva,
  yankMultiLinkUrl: () => {
    session = beginHints("yml");
  },
  yankRangeText: () => {
    session = beginHints("ydv");
  },
  yankRangeLinkUrl: () => {
    session = beginHints("ydl");
  },
  openMultiLinks: () => {
    session = beginHints("om");
  },
  followMultiClickAny: () => {
    session = beginHints("mc");
  },
  followMultiClick: () => {
    session = beginHints("ymf");
  },
  hoverElement: () => {
    session = beginHints("h");
  },
  showHelp: () => {
    showHelp([...mappings, ...projectsMappings]);
  },
  downloadImage: () => { session = beginHints("di"); },
  downloadFavicon: () => { downloadFavicon(); },
  copyImage:     () => { session = beginHints("ci"); },
  copySvg:       () => { session = beginHints("cs"); },
  scrollBlock:   () => { session = beginHints("sb"); if (!session) showToast("No scrollable blocks", ""); },
  blockSize:     () => { hideBlockSize(); session = beginHints("bs"); if (!session) showToast("No blocks", ""); },
  openImage:     () => { session = beginHints("oI"); },
  openIncognito: () => { chrome.runtime.sendMessage({ type: "openIncognito" }) },
  editUrlCurrentTab: () => {
    showPrompt("Open URL in current tab", window.location.href, (url) => {
      window.location.href = url;
    });
  },
  editUrlNewTab: () => {
    showPrompt("Open URL in new tab", window.location.href, (url) => {
      chrome.runtime.sendMessage({ type: "navigateTo", url });
    });
  },
  yankUrl: () => {
    const url = window.location.href;
    writeText(url);
    showToast(url);
  },
  yankUrlPath: () => {
    const path = window.location.pathname;
    writeText(path);
    showToast(path);
  },
  yankUrlDomainName: () => {
    const name = window.location.host.replace(/^www\./, "");
    writeText(name);
    showToast(name);
  },
  yankUrlDomain: () => {
    const domain = window.location.origin;
    writeText(domain);
    showToast(domain);
  },
  scrollDown: () => {
    startScroll(1);
  },
  scrollUp: () => {
    startScroll(-1);
  },
  slowScrollDown: () => {
    startScroll(1, true);
  },
  slowScrollUp: () => {
    startScroll(-1, true);
  },
  historyBack:    () => { history.back() },
  historyForward: () => { history.forward() },
  showHistory: () => {
    chrome.runtime.sendMessage({ type: "searchHistory" }, (res) => {
      const items: HistoryEntry[] = res?.items ?? [];
      showHistorySearch(items, (url, sameTab) => {
        if (sameTab) window.location.href = url;
        else chrome.runtime.sendMessage({ type: "navigateTo", url });
      });
    });
  },
  findInPage: () => { showFind(); },
  findInFields: () => { showFind("fields"); },
  scrollToTop: scrollToTop,
  scrollToBottom: scrollToBottom,
  saveScrollPos: saveScrollPos,
  goScrollPos: goScrollPos,
  goUpUrl: () => {
    const url = new URL(window.location.href);
    const path = url.pathname.replace(/\/$/, "");
    const up = path.lastIndexOf("/");
    url.pathname = up >= 0 ? path.slice(0, up) + "/" : "/";
    url.search = "";
    url.hash = "";
    window.location.href = url.href;
  },
  goRootUrl: () => {
    window.location.href = window.location.origin + "/";
  },
  openRootUrlNewTab: () => { chrome.runtime.sendMessage({ type: "navigateTo", url: window.location.origin + "/" }) },
  goExtensions:         () => { chrome.runtime.sendMessage({ type: "navigateTo", url: "chrome://extensions/" }) },
  goExtensionShortcuts: () => { chrome.runtime.sendMessage({ type: "navigateTo", url: "chrome://extensions/shortcuts" }) },
  goDownloads:          () => { chrome.runtime.sendMessage({ type: "navigateTo", url: "chrome://downloads/" }) },
  goWpAdmin: () => { void goWpPostEdit(); },
  goWpUpdatesPlugins: () => {
    window.location.href = wpAdminUrl(document, window.location.href, "index.php?page=mpsum-update-options&tab=plugins").href;
  },
  goAtfEmailSettings: () => {
    window.location.href = wpAdminUrl(document, window.location.href, "options-general.php?page=atf-email-gateway").href;
  },
  goFluentSmtp: () => {
    const url = wpAdminUrl(document, window.location.href, "options-general.php?page=fluent-mail#/connections").href;
    chrome.runtime.sendMessage({ type: "navigateTo", url, left: true });
  },
  goAdminLogin: () => { void goAdminLogin(); },
  goAdminLoginProgress: () => { void goAdminLogin(true); },
  yankPageId: () => {
    const bodyId = extractPostIdFromBodyClass();
    if (bodyId) { writeText(bodyId); showToast(bodyId); return; }

    const urlId = extractPostIdFromUrl();
    if (urlId) { writeText(urlId); showToast(urlId); return; }

    showErrorToast("Not found in body class; not found in URL", "");
  },
  prevTab:      () => { chrome.runtime.sendMessage({ type: "prevTab" }) },
  nextTab:      () => { chrome.runtime.sendMessage({ type: "nextTab" }) },
  moveTabRight: () => { chrome.runtime.sendMessage({ type: "moveTabRight" }) },
  moveTabLeft:  () => { chrome.runtime.sendMessage({ type: "moveTabLeft" }) },
  duplicateTab:     () => { chrome.runtime.sendMessage({ type: "duplicateTab" }) },
  newTab:           () => { chrome.runtime.sendMessage({ type: "newTab" }) },
  openClipboardUrl: () => { void openClipboardUrl(); },
  closeTab:         () => { chrome.runtime.sendMessage({ type: "closeTab" }) },
  restoreTab:       () => { chrome.runtime.sendMessage({ type: "restoreTab" }) },
  reloadTab:        () => { chrome.runtime.sendMessage({ type: "reloadTab" }) },
  reloadTabHard:    () => { chrome.runtime.sendMessage({ type: "reloadTabHard" }) },
  closeTabsRight:   () => { chrome.runtime.sendMessage({ type: "closeTabsRight" }) },
  closeTabsOthers:  () => { chrome.runtime.sendMessage({ type: "closeTabsOthers" }) },
  showProjects:     () => { void showProjects() },
  saveProject:      () => { void showProjects(true) },
  moveTabToWindow: () => {
    chrome.runtime.sendMessage({ type: "getOtherWindowTabs" }, (res) => {
      if (!res?.windows?.length) return;
      onWindowPicked = (win) => { chrome.runtime.sendMessage({ type: "moveTabToWindowId", targetWindowId: win.id }); };
      winSession = beginWindowPick(res.windows);
    });
  },
  syncScroll: () => {
    if (stopScrollSync()) return;
    chrome.runtime.sendMessage({ type: "getOtherWindowTabs" }, (res) => {
      if (!res?.windows?.length) { showToast("No other browser window", ""); return; }
      onWindowPicked = (win) => {
        const tab = win.tabs.find((t) => t.active);
        if (tab) startScrollSync(tab.id);
      };
      winSession = beginWindowPick(res.windows);
    });
  },
  imageInfo: () => {
    session = beginHints("ii");
  },
  imageList: () => { showImageList(); },
  copyImagePath: () => {
    session = beginHints("ip");
  },
  copyImageName: () => {
    session = beginHints("in");
  },
  copyImageBasename: () => {
    session = beginHints("ib");
  },
  copyTableColumn: () => { session = beginHints("ctc"); },
  copyTableMultiColumn: () => { session = beginHints("ctmc"); },
  pasteTableColumn: () => { session = beginHints("ptc"); },
  showSeoInfo: () => { showSeoInfo(); },
  showWpPhp: () => { showWpPhp(); },
  showWpCache: () => { showWpCache(); },
  showWpSmtp: () => { showWpSmtp(); },
  toggleWpMigration: () => toggleWpMigration(),
  deleteFluentSmtp: () => { deleteFluentSmtp(); },
  copyWpThemeName: () => {
    const theme = extractWpThemeName();
    if (!theme) { showErrorToast("WP theme not found", ""); return; }
    writeText(theme);
    showToast(theme);
  },
  uploadWpPlugin: () => { uploadWpPlugin(); },
  installWpZipPlugin: () => { installWpZipPlugin(ATF_EMAIL_ZIP); },
  installWpSecurity: () => {
    void installWpSecurity(() => { installWpZipPlugin(WP_SECURITY_PHP); });
  },
  installWpMigrationZip: () => { installWpZipPlugin(AIOWM_ZIP); },
  makeWpBackup: () => makeWpBackup(),
  copyWpBackupLink: () => copyWpBackupLink(startBackupLinkHints),
  deleteOldWpBackups: () => deleteOldWpBackups(),
  findInAccess: () => { void findInAccess(); },
  fillDigitalPlugins: () => { void fillDigitalPlugins(); },
  fillDigitalWp: () => { void fillDigitalWp(); },
  showCf7FormId: () => { session = beginHints("cf"); if (!session) showToast("No Contact Form 7 forms", ""); },
  blockWpLoginUpdates: () => { blockWpLoginUpdates(); },
  enableWpLoginUpdates: () => { enableWpLoginUpdates(); },
  updateWpPlugins: () => { updateWpPlugins(); },
  updateWpCore: () => { updateWpCore(); },
  updateWpTranslations: () => { updateWpTranslations(); },
  updateSites: () => { toggleUpdateSites(); },
  closeUpdateSites: () => { closeUpdateSites(); },
  validateWpForms: () => { validateWpForms(); },
  editWpFormMail: () => { editWpFormMail(); },
  disableWpUserBar: () => { disableWpUserBar(); },
  installFileManager: () => { installFileManager(); },
  deleteFileManager: () => { deleteFileManager(); },
  showSeoHeadings: () => { showSeoHeadings(); },
  showSeoRelLinks: () => { showSeoRelLinks(); },
  showFonts: () => { showFontList(); },
  showColors: () => { showColorList(startColorPick); },
  pickColor: () => { startColorPick(); },
  copyTextStyles: () => { startTextStylePick(); },
  showClassNames: () => { showClassNames(); },
  showCf7Ids: () => { showCf7Ids(); },
  showLinkHref:  () => { hideLinkHrefs(); session = beginHints("sl"); if (!session) showToast("No links", ""); },
  showLinkHrefs: () => { showLinkHrefs(); },
  fullScreenshot: () => {
    chrome.runtime.sendMessage({ type: "fullScreenshot" }, (res?: { ok: boolean; file?: string; truncated?: boolean; error?: string }) => {
      if (chrome.runtime.lastError || !res) { showErrorToast("no response", "Screenshot failed: "); return; }
      if (!res.ok) { showErrorToast(res.error ?? "unknown error", "Screenshot failed: "); return; }
      showToast(res.file ?? "", res.truncated ? "Saved (cut at 32000px): " : "Saved: ");
    });
  },
  menuScreenshots: () => { startMenuScreenshots("desktop"); },
  menuScreenshotsMobile: () => { startMenuScreenshots("mobile"); },
  showSeoBlankLinks: () => { showSeoBlankLinks(); },
  inputEdit: () => { session = beginHints("ie"); },
  inputEditStart: () => { session = beginHints("is"); },
  inputClearEdit: () => { session = beginHints("ic"); },
  inputPaste: () => { session = beginHints("pi"); },
  zoomFitWindow: () => {
    const contentWidth = Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth ?? 0);
    const ratio = contentWidth > 0 ? window.innerWidth / contentWidth : 1;
    chrome.runtime.sendMessage({ type: "zoomFitWindow", ratio });
  },
  zoomFull:      () => { chrome.runtime.sendMessage({ type: "zoomFull" }) },
  zoomIn:        () => { chrome.runtime.sendMessage({ type: "zoomIn" }) },
  zoomOut:       () => { chrome.runtime.sendMessage({ type: "zoomOut" }) },
  goToTab: () => {
    chrome.runtime.sendMessage({ type: "getTabs" }, (res) => {
      if (!res?.tabs?.length) return;
      tabSession = beginTabSwitch(res.tabs);
    });
  },
  seekTimecode: () => { showTimecode() },
  saveTimecode: () => { saveCurrentTimecode() },
  goToTime: () => { goToTime() },
  exportTimecodes: () => { exportTimecodes() },
  importTimecodes: () => { importTimecodes() },
  speedUp: () => {
    const video = document.querySelector('video')
    if (!video) return
    const rate = Math.min(Math.round((video.playbackRate + 0.25) * 100) / 100, 4)
    video.playbackRate = rate
    showToast(`${rate}×`, 'Speed: ')
  },
  speedDown: () => {
    const video = document.querySelector('video')
    if (!video) return
    const rate = Math.max(Math.round((video.playbackRate - 0.25) * 100) / 100, 0.25)
    video.playbackRate = rate
    showToast(`${rate}×`, 'Speed: ')
  },
  seekBack: () => { seekVideo(-10 * currentCount) },
  seekForward: () => { seekVideo(10 * currentCount) },
  videoQuality: () => { void applyBestQuality() },
  reloadExtension: () => { try { chrome.runtime.sendMessage({ type: "reloadExtension" }) } catch {} },
  toggleSite: () => { if (siteHost) void toggleSite(siteHost) },
  videoFullscreen: () => {
    const btn = document.querySelector('.ytp-fullscreen-button') as HTMLElement | null
    btn?.click()
  },
  openVideoNewTab: () => { session = beginHints("oV"); },
  yankVideoUrl: () => {
    const id = new URLSearchParams(window.location.search).get("v");
    if (!id) { showErrorToast("No YouTube video ID in URL"); return; }
    const url = `https://www.youtube.com/watch?v=${id}`;
    writeText(url);
    showToast(url);
  },
  deleteCookiesRefresh: () => {
    chrome.runtime.sendMessage({ type: "getCookies", url: window.location.href }, (res) => {
      showCookieConfirm(window.location.href, res?.cookies ?? []);
    });
  },
};

// Actions that scroll continuously — need keyup to stop
const continuousActions = new Set<Action>(["scrollDown", "scrollUp", "slowScrollDown", "slowScrollUp"]);

const keyMap = new Map<string, Action>(
  mappings.filter(({ hotkey }) => !hotkey.startsWith("A-")).map(({ hotkey, action }) => [hotkey, action as Action]),
);

const altKeyMap = new Map<string, Action>(
  mappings.filter(({ hotkey }) => hotkey.startsWith("A-")).map(({ hotkey, action }) => [hotkey.slice(2), action as Action]),
);

// All proper prefixes of multi-char hotkeys (e.g. "y", "ym", "g", ">", "<", "d")
const prefixStrings = new Set<string>();
for (const hotkey of keyMap.keys()) {
  for (let i = 1; i < hotkey.length; i++) prefixStrings.add(hotkey.slice(0, i));
}

let pendingPrefix = "";
let prefixTimeout: ReturnType<typeof setTimeout> | null = null;

let countPrefix = "";
let countTimeout: ReturnType<typeof setTimeout> | null = null;
let currentCount = 1;

function clearPending(): void {
  pendingPrefix = "";
  hideWhichKey();
  if (prefixTimeout !== null) {
    clearTimeout(prefixTimeout);
    prefixTimeout = null;
  }
}

function clearCount(): void {
  countPrefix = "";
  if (countTimeout !== null) {
    clearTimeout(countTimeout);
    countTimeout = null;
  }
}

// Panels and overlays open in the top frame: inside an iframe they'd be clipped to it.
// Hints, scrolling, find etc. stay in the frame they were pressed in.
const topFrameActions = new Set<Action>([
  "showProjects", "saveProject", "showHelp", "showHistory", "goToTab", "syncScroll",
  "showSeoInfo", "showSeoHeadings", "showSeoRelLinks", "showSeoBlankLinks", "showFonts", "showColors", "editUrlCurrentTab", "editUrlNewTab", "openRootUrlNewTab",
  "showWpCache", "showWpSmtp", "installWpSecurity", "updateSites", "closeUpdateSites", "menuScreenshots", "menuScreenshotsMobile", "downloadFavicon",
]);

function formatVideoTime(t: number): string {
  const s = Math.floor(t);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

function seekVideo(delta: number): void {
  const video = document.querySelector("video");
  if (!video) return;
  const max = Number.isFinite(video.duration) ? video.duration : Infinity;
  video.currentTime = Math.min(Math.max(video.currentTime + delta, 0), max);
  showToast(`${delta > 0 ? "+" : ""}${delta}s → ${formatVideoTime(video.currentTime)}`, "Seek: ");
}

// Steps of the open `Us` panel turn green when they run. Marked before running: most of them
// navigate away. An action that didn't start (returned false) is unmarked again.
function runAction(action: Action): void {
  const isStep = markUpdateStep(action, true);
  const result = actions[action]();
  if (!isStep) return;
  void Promise.resolve(result).then((ok) => { if (ok === false) markUpdateStep(action, false); });
}

function dispatchAction(action: Action): void {
  currentCount = countPrefix ? Math.max(1, parseInt(countPrefix, 10)) : 1;
  clearCount();
  if (window !== window.top && topFrameActions.has(action)) {
    // Background relays it to frame 0; if that fails (no content script there), run here.
    chrome.runtime.sendMessage({ type: "runInTopFrame", action }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) actions[action]();
    });
    return;
  }
  runAction(action);
}

if (window === window.top) {
  chrome.runtime.onMessage.addListener((msg: { type?: string; action?: string; text?: string }, _sender, sendResponse) => {
    if (msg.type === "pageToast" && msg.text) { showToast("", msg.text); return; }
    if (msg.type !== "runAction" || !msg.action || !topFrameActions.has(msg.action as Action)) return;
    // Keyboard focus is still inside the iframe: take it back, or keys typed into the
    // overlay (tab switcher labels etc.) would go to the frame.
    if (document.activeElement?.tagName === "IFRAME") (document.activeElement as HTMLElement).blur();
    window.focus();
    actions[msg.action as Action]();
    sendResponse({ ok: true });
  });
}

// Per-site off switch (see sites.ts). Iframes follow the top page's host, so a site
// is switched off as a whole, embedded frames included.
const siteHost = hostOf(location.ancestorOrigins?.length ? location.ancestorOrigins[location.ancestorOrigins.length - 1] : location.href);
let siteDisabled = false;

function applySiteState(list: string[], notify: boolean): void {
  const disabled = !!siteHost && list.includes(siteHost);
  if (disabled === siteDisabled) return;
  siteDisabled = disabled;
  if (disabled) {
    clearPending();
    clearCount();
    stopScroll();
  }
  if (notify && window === window.top) {
    showToast(disabled ? `off on ${siteHost} (Alt+\\ to enable)` : `on for ${siteHost}`, "Vimium: ");
  }
}

void getDisabledSites().then((list) => applySiteState(list, false));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[DISABLED_SITES_KEY]) {
    const list = changes[DISABLED_SITES_KEY].newValue;
    applySiteState(Array.isArray(list) ? list : [], true);
  }
});

function isEditableEl(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input") {
    const type = (el as HTMLInputElement).type.toLowerCase();
    return !["checkbox", "radio", "button", "submit", "reset", "image", "file", "range", "color"].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

// document.activeElement stops at a shadow host — inputs inside web components
// (open shadow roots) are only reachable through shadowRoot.activeElement / composedPath
function isEditing(e?: KeyboardEvent): boolean {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  if (isEditableEl(el)) return true;
  const target = e?.composedPath()[0];
  return target instanceof Element && isEditableEl(target);
}

const hookedDocs = new WeakSet<Document>();

document.addEventListener('focusin', (e) => {
  const el = e.target as HTMLElement;
  if (el.tagName !== 'IFRAME') return;
  const iframe = el as HTMLIFrameElement;
  try {
    const doc = iframe.contentDocument;
    if (!doc || hookedDocs.has(doc)) return;
    hookedDocs.add(doc);
    doc.addEventListener('keydown', (ke) => {
      if (ke.key !== 'Escape') return;
      ke.preventDefault();
      ke.stopImmediatePropagation();
      (doc.activeElement as HTMLElement)?.blur();
      iframe.blur();
      window.focus();
    }, { capture: true });
  } catch {}
}, true);

document.addEventListener(
  "keydown",
  (e: KeyboardEvent) => {
    // Alt+\ (toggleSite) is the only key still handled on a disabled site
    if (siteDisabled) {
      if (e.altKey && !e.ctrlKey && !e.metaKey && altKeyMap.get(physicalKey(e)) === "toggleSite") {
        e.preventDefault();
        actions.toggleSite();
      }
      return;
    }
    if (isWpPhpVisible()) {
      if (e.key === "Escape" || e.key === "q") {
        hideWpPhp();
        e.preventDefault();
      }
      return;
    }
    if (isWpSmtpVisible()) {
      const key = physicalKey(e);
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (key === "Escape" || key === "q") { hideWpSmtp(); e.preventDefault(); }
      else if (key === "i" && !e.repeat) { installFromWpSmtp(); e.preventDefault(); }
      return;
    }
    if (isWpCacheVisible()) {
      const key = physicalKey(e);
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (key === "Escape" || key === "q") { hideWpCache(); e.preventDefault(); }
      else if (key === "r" && !e.repeat) { refreshWpCache(); e.preventDefault(); }
      return;
    }
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'AltGraph'].includes(e.key)) return;
    // The projects panel handles every key itself, including Escape and Ctrl combos
    if (isProjectsVisible()) return;
    // Same for the images panel (Ia): its filter input handles every key
    if (isImageListVisible()) return;
    // And the colors panel (Sco)
    if (isColorListVisible()) return;

    // Ctrl+[ (как в vim) отменяет labels — Escape может перехватить страница (закрыть popup)
    const ctrlBracket = e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'BracketLeft'
      && (session !== null || tabSession !== null || winSession !== null);

    if ((e.ctrlKey || e.metaKey) && !ctrlBracket) return;

    const key = ctrlBracket ? 'Escape' : physicalKey(e);

    if (e.altKey) {
      const action = altKeyMap.get(key);
      if (action) {
        e.preventDefault();
        actions[action]();
      }
      return;
    }

    if (isPromptVisible()) {
      if (e.key === "Escape") { hidePrompt(); e.preventDefault(); }
      return;
    }


    if (winSession) {
      e.preventDefault();
      e.stopPropagation();
      const { result, windowId } = typeWindowPick(winSession, key);
      if (result !== "continue") {
        const picked = winSession.windows.find((w) => w.id === windowId);
        endWindowPick(winSession);
        winSession = null;
        if (result === "done" && picked) onWindowPicked(picked);
      }
      return;
    }

    if (tabSession) {
      e.preventDefault();
      e.stopPropagation();
      const { result, tabId } = typeTabSwitch(tabSession, key);
      if (result !== "continue") {
        endTabSwitch(tabSession);
        tabSession = null;
        if (result === "done" && tabId !== undefined) {
          chrome.runtime.sendMessage({ type: "switchToTab", tabId });
        }
      }
      return;
    }

    if (session) {
      e.preventDefault();
      e.stopPropagation();
      const mode = session.mode;
      const result = typeHint(session, key);
      if (result !== "continue") {
        endHints(session);
        session = null;
        // For f/F/c: return focus to page after the hint ends (done or Escape-cancel)
        // Skip blur if a <select> is focused (user may have just opened a dropdown)
        if (mode === 'f' || mode === 'F' || mode === 'c') {
          const active = document.activeElement;
          if (!active || active.tagName.toLowerCase() !== 'select') {
            (active as HTMLElement)?.blur();
            window.focus();
          }
        }
      }
      return;
    }

    if (e.key === "Escape") {
      clearCount();
      if (isTimecodeVisible()) { e.preventDefault(); return; }
      if (isWhichKeyVisible()) { clearPending(); e.preventDefault(); return; }
      if (isCookieConfirmVisible()) { hideCookieConfirm(); e.preventDefault(); return; }
      if (isImageInfoVisible()) { hideImageInfo(); e.preventDefault(); return; }
      if (isBlockSizeVisible()) { hideBlockSize(); e.preventDefault(); return; }
      if (isSeoInfoVisible()) { hideSeoInfo(); e.preventDefault(); return; }
      if (isSeoHeadingsVisible()) { hideSeoHeadings(); e.preventDefault(); return; }
      if (isSeoRelLinksVisible()) { hideSeoRelLinks(); e.preventDefault(); return; }
      if (isColorPickActive()) { stopColorPick(); e.preventDefault(); return; }
      if (isFontListVisible()) { hideFontList(); e.preventDefault(); return; }
      if (isClassNamesVisible()) { hideClassNames(); e.preventDefault(); return; }
      if (isCf7IdsVisible()) { hideCf7Ids(); e.preventDefault(); return; }
      if (isLinkHrefsVisible()) { hideLinkHrefs(); e.preventDefault(); return; }
      if (isHistorySearchVisible()) { hideHistorySearch(); e.preventDefault(); return; }
      if (isFindVisible()) { hideFind(); e.preventDefault(); return; }
      if (isPromptVisible()) { hidePrompt(); return; }
      if (isHelpVisible()) { hideHelp(); return; }
      if (clearScrollTarget()) { e.preventDefault(); return; }
      (document.activeElement as HTMLElement)?.blur();
      if (window.frameElement) {
        (window.frameElement as HTMLElement).blur();
        window.parent.focus();
      }
      unhoverLast();
      return;
    }

    if (isTimecodeVisible() && key === "q") { hideTimecode(); e.preventDefault(); return; }
    if (isCookieConfirmVisible() && key === "q") { hideCookieConfirm(); e.preventDefault(); return; }
    if (isImageInfoVisible() && key === "q") { hideImageInfo(); e.preventDefault(); return; }
    if (isBlockSizeVisible() && key === "q") { hideBlockSize(); e.preventDefault(); return; }
    if (isSeoInfoVisible() && key === "q") { hideSeoInfo(); e.preventDefault(); return; }
    if (isSeoHeadingsVisible() && key === "q") { hideSeoHeadings(); e.preventDefault(); return; }
    if (isSeoRelLinksVisible() && key === "q") { hideSeoRelLinks(); e.preventDefault(); return; }
    if (isColorPickActive() && key === "q") { stopColorPick(); e.preventDefault(); return; }
    if (isFontListVisible() && key === "q") { hideFontList(); e.preventDefault(); return; }
    if (isClassNamesVisible() && key === "q") { hideClassNames(); e.preventDefault(); return; }
    if (isCf7IdsVisible() && key === "q") { hideCf7Ids(); e.preventDefault(); return; }
    if (isLinkHrefsVisible() && key === "q") { hideLinkHrefs(); e.preventDefault(); return; }
    if (isHelpVisible() && key === "q") { hideHelp(); e.preventDefault(); return; }

    if (isHelpVisible()) return;
    if (isHistorySearchVisible()) return;
    if (isFindVisible()) return;

    if (isEditing(e)) return;
    if (e.repeat) return; // ignore OS key-repeat, we handle held keys ourselves

    if (!pendingPrefix && countPrefix === "" && /^[1-9]$/.test(e.key)) {
      e.preventDefault();
      countPrefix = e.key;
      if (countTimeout !== null) clearTimeout(countTimeout);
      countTimeout = setTimeout(clearCount, 5000);
      return;
    }
    if (!pendingPrefix && countPrefix !== "" && /^[0-9]$/.test(e.key)) {
      e.preventDefault();
      countPrefix += e.key;
      if (countTimeout !== null) clearTimeout(countTimeout);
      countTimeout = setTimeout(clearCount, 5000);
      return;
    }

    if (pendingPrefix) {
      const combo = pendingPrefix + key;
      if (keyMap.has(combo)) {
        clearPending();
        e.preventDefault();
        dispatchAction(keyMap.get(combo)!);
      } else if (prefixStrings.has(combo)) {
        e.preventDefault();
        pendingPrefix = combo;
        if (prefixTimeout !== null) clearTimeout(prefixTimeout);
        prefixTimeout = setTimeout(clearPending, 5000);
        showWhichKey(pendingPrefix, mappings);
      } else {
        clearPending();
        clearCount();
      }
      return;
    }

    if (prefixStrings.has(key)) {
      e.preventDefault();
      pendingPrefix = key;
      prefixTimeout = setTimeout(clearPending, 5000);
      showWhichKey(pendingPrefix, mappings);
      return;
    }

    const action = keyMap.get(key);
    if (action) {
      e.preventDefault();
      dispatchAction(action);
    } else {
      clearCount();
    }
  },
  true,
);

document.addEventListener(
  "keyup",
  (e: KeyboardEvent) => {
    if (siteDisabled) return;
    const action = keyMap.get(physicalKey(e));
    if (action && continuousActions.has(action)) {
      stopScroll();
    }
  },
  true,
);

chrome.storage.local.get("reloadedToast", (res) => {
  if (res.reloadedToast) {
    chrome.storage.local.remove("reloadedToast");
    showToast("Extension reloaded", "");
  }
});

initScrollSync();
initUpdateSites((action) => runAction(action as Action));
resumeWpMigration();
resumeFluentSmtpDelete();
resumeWpBackup();
resumeWpBackupLink(startBackupLinkHints);
resumeWpBackupDelete();
resumeWpNewPlugin();
resumeWpZipPlugin();
resumeAccessSearch();
resumeWpUpdatePlugins();
resumeWpUpdateCore();
resumeWpValidateForms();
resumeWpFormMail();
resumeWpUserBar();
resumeFileManagerInstall();
resumeFileManagerDelete();
startTimecodeWatcher();
