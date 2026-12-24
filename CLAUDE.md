# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
bun run build        # type-check + lint + build to dist/
bun run dev          # watch mode (no type-check/lint)
bun run type:check   # tsc --noEmit only
bun run lint         # eslint only
bun run lint:fix     # eslint with auto-fix
```

No tests exist in this project.

**Always run `bun run build` at the end of a coding task** (see the `build` skill in `.claude/skills/build/`). After it passes, remind the user to reload the extension manually in `chrome://extensions`.

To load the extension in Chrome: open `chrome://extensions`, enable Developer mode, click "Load unpacked", and select the `dist/` folder.

## Architecture

This is a Manifest V3 Chrome extension with two independent scripts built from `src/` into `dist/`:

**content.ts** — injected into every page. Owns the keyboard event pipeline: reads hotkey→action mappings from `maps.csv` (parsed at build time into a JS array by a Vite plugin), resolves n-character chord sequences (e.g. `g`, `gg`, `ymv`, `oml`), and dispatches to action handlers. Tab-related actions are forwarded to the background via `chrome.runtime.sendMessage`. In-page actions (scroll, hints, hover, help, prompt) are handled directly.

**background.ts** — service worker. Receives messages from content and executes them using `chrome.tabs` / `chrome.sessions` / `chrome.downloads` APIs. Message types: `openTab`, `navigateTo`, `downloadImage`, plus the standard tab management types in `knownTypes`.

**Top-frame overlays** — `content.ts` runs in every frame (`all_frames`). Actions in `topFrameActions` (projects, help, history, tab switcher, SEO panels, edit URL) pressed inside an iframe are sent as `runInTopFrame` → background → `chrome.tabs.sendMessage(..., { frameId: 0 })` → the top frame's `runAction` listener, which blurs the focused iframe and runs the action, so the overlay isn't clipped to the frame. If the top frame doesn't answer, the action runs in the iframe as before. Hints, scroll, find etc. stay in the frame.

**Hotkey system** — `maps.csv` is the single source of truth for all keybindings. Columns: `hotkey`, `action`, `description`, `group`. Hotkeys support:
- Single keys: `f`, `G`, `x`
- N-char chords: `gg`, `yv`, `ymv`, `oml` (prefix keys are auto-detected at build time)
- Alt combos: `A-h` prefix notation (e.g. `A-h` = Alt+H)

The `group` column is used by the help popup (`help.ts`) for display grouping. Defined groups, in CSV order: `scroll`, `history`, `tab`, `click`, `copy`, `table`, `input`, `image`, `url`, `wordpress`, `digital`, `seo`, `zoom`, `video`, `timecode`, `find`, `dev`. Rows for the same group must stay contiguous — `help.ts` starts a new group header whenever the `group` value changes between consecutive rows.

Adding a new action requires: a new row in `maps.csv`, a new entry in the `Action` union type in `content.ts`, and a handler in the `actions` record. For background actions, also handle the message type in `background.ts`.

**Hints system** (`hints.ts`) — activated by various keys. Overlays labeled `<div>` nodes at viewport coordinates. Labels use home-row chars (`sadfjklewcmpgh`), single-char for ≤14 elements, two-char pairs beyond that. `typeHint` filters visible hints on each keypress; `endHints` removes the container.

Hint placement: each hint is placed at the element's own `getBoundingClientRect()` top-left. `getClickable()` excludes elements inside `<svg>` from the cursor-pointer check (they only inherit cursor and are not independently clickable), preventing duplicate stacked hints on icon buttons.

Hint modes (hotkeys are from `maps.csv` — check there for the authoritative list):
- `f` — follow link (click) in current tab. Links clicked via hints (`f`, `F`, `om`, generic click modes) get `.bs-clicked-link` → green text until reload
- `F` — follow link in new tab
- `c` — toggle checkbox / radio / select
- `oml` — open multiple links in background tabs (Enter to finish)
- `C` — multi-toggle: toggle multiple checkboxes / radios then Enter
- `P` — multi-click: click multiple clickable elements (buttons, links…) then Enter
- `yv` — copy element `innerText` to clipboard
- `yl` — copy link `href` to clipboard
- `yi` — copy input/textarea value (or placeholder if empty)
- `yh` — hints on every visible element with a non-empty `id` (`bs-*` ids skipped); each hint shows its label plus `#id`, picking one copies the id
- `inc` / `inmc` — hints on inputs / textareas with a `name` (shown next to the label); copy one name / several joined by a space (Enter to finish, duplicates skipped)
- `wcfi` — hints on Contact Form 7 forms (`form.wpcf7-form` or with a `_wpcf7` field); each hint shows `CF7 #<id>` (from `_wpcf7`, fallback `wpcf7-f<id>` in the unit tag), picking one copies the id + toast
- `wamcdl` — All-in-One WP Migration: opens `admin.php?page=ai1wm_backups` (sessionStorage `bs-wp-backup-link`, waits up to 8 s for the list), hints on `.ai1wm-backup-filename` (mode `wb`, `wpbackuplink.ts`); picking one copies the row's `a[download]` href (fallback `<site>/wp-content/ai1wm-backups/<file>`). Calls `checkAiowmVersion()` first
- `wamdb` — not a hint mode (`wpbackupdelete.ts`): All-in-One WP Migration backups page (sessionStorage `bs-wp-backup-delete`), prompt for a count (rows listed bottom-up, typed N highlights rows 1..N via `showPrompt(..., upTo)`), y/n with the names, then deletes that many from the bottom of the list (oldest; the newest is always kept) by POSTing `secret_key` + `archive` to `admin-ajax.php?action=ai1wm_backups` (key: `"secret_key"` in any inline `var ai1wm_*` script, fallback background `aiowmSecretKey` reads `window.ai1wm_backups` in the MAIN world) — the ⋯ → Delete item's `confirm()` can't be accepted from a content script — and reloads with the result toast. Calls `checkAiowmVersion()` first
- `hci` / `hco` — copy inner / outer HTML: `Scl`-style class badges (`buildClassHints` in `classnames.ts`) for elements in the viewport, with a hint label on every line; only elements with classes `Scl` would show (hint mode: elements smaller than 24×24 px skipped, each line shows only the first class + `+N`; after the first typed char non-matching badges hide and the matching lines show all classes)
- `ymv` — multi-select copy: accumulate text from multiple elements, Enter to copy all joined by `\n`
- `Tc` / `Tmc` — copy table column / multiple table columns
- `A-h` — hover element: activates CSS `:hover` via stylesheet rewriting + dispatches JS mouse events up ancestor chain
- `Id` — download image via `chrome.downloads`
- `Ifd` — not a hint mode: `favicon.ts` collects favicon URLs (largest `<link rel="icon">` first, SVG wins; then `/favicon.ico`, then apple-touch-icon), background `downloadFavicon` downloads the first one that really is an image as `<host>-favicon.<ext>`
- `Ic` — copy image to clipboard as PNG blob (canvas approach for cross-origin, when `navigator.clipboard.write` is available); falls back to `execCommand('copy')` via a `Range` selection on the `<img>` element on HTTP pages or when the canvas/CORS path fails
- `Io` — open image src in new tab
- `ys` — copy SVG code to clipboard; only top-level `<svg>` elements get hints (nested SVGs excluded)
- `bs` — hints on visible block-level elements (wrappers with the same box as their parent skipped, max 196, largest kept); picking one outlines it and shows a popup with size, content size, padding/border/margin, box-sizing, scroll size (`blocksize.ts`). Escape / `q` closes
- `Ii` — show image info popup (dimensions, file size, type)
- `Ia` — not a hint mode: `imagelist.ts` opens a scrollable panel of every `<img>` on the page (thumbnail, natural/shown size, type, file size from Resource Timing, alt, path; hidden ones dimmed) with a filter input on top (every space-separated term must match name/size/type/alt/path). The input owns the keyboard — content.ts returns early while the panel is open (like Projects), and panel mousedown is prevented so focus stays in the input: Tab/↓/Ctrl+J next, Shift+Tab/↑/Ctrl+K prev (wrap), PgDn/PgUp ±5, Enter scrolls to the image and marks it with a green inset outline (same #22c55e as clicked links) (`.bs-imglist-picked`; inset because overflow:hidden parents clip an outer outline, moves to the next picked image), Ctrl+O opens it in a background tab, Ctrl+Y/Ctrl+E/Ctrl+B copy path/name/basename, Escape close

**Hover system** (`hints.ts`) — `A-h` activates hover mode. Two-pronged approach:
1. CSS injection: reads all page stylesheets, rewrites `:hover` → `[data-bs-hover]`, injects as `<style>` tag, adds `data-bs-hover` attribute to target and ancestors. Handles CSS `:hover` effects (e.g. WordPress row-actions).
2. JS events: dispatches `mouseenter` (non-bubbling) on each ancestor from root to target, then `mouseover` + `mousemove` on target. Handles JS event listener-based hover effects (e.g. Vue `@mouseenter`).
Escape calls `unhoverLast()` which reverses both.

**Scroll block** (`Sb`) — hint mode `sb` labels every visible element with vertical overflow (`overflow-y: auto|scroll|overlay` and `scrollHeight > clientHeight`, excluding `html`/`body`). Picking one calls `setScrollTarget` in `scroll.ts`: j/k/J/K/gg/G then scroll that element instead of the window (the element is not focused, so editors like CodeMirror don't capture the keys). Escape (`clearScrollTarget`) switches back to page scrolling; a removed element resets it automatically.

**Window sync** (`scrollsync.ts` in the page, `tabsync.ts` in background) — `Ss` opens the `tw` window picker (`onWindowPicked` in content.ts says what the pick does) and pairs the current tab with the active tab of the picked window; scroll, clicks and page changes then go both ways until `Ss` again in one of them, a click on the `⇄ Sync on ×` badge (bottom right of both pages), or one tab closes. Pairs are in `chrome.storage.session` `bs-sync-pairs` by tab id, so they survive navigation to other sites; each top frame asks for its `state` on load.
- Scroll: same page height → same pixel, different → same share of the page. Echo events (150 ms after a synced scroll) are ignored. Window scroll only, not inner blocks (`Sb`).
- Clicks: only user clicks (mouse or `simulateClick` from hints), sent as CSS path + text; the other tab clicks only if the text matches too. Checkboxes / radios sync their state. Not repeated: submit buttons (would submit twice), text fields / selects, typing, modifier clicks, clicks inside iframes, plain page links (the URL sync covers those).
- Pages: background `tabs.onUpdated` waits 250 ms, then sends the other tab to the same URL. Tabs paired on different origins (live / staging) keep their own origin. Skipped: hash-only changes (except `#/` `#!` routers) and URLs with `_wpnonce` (would run the action twice). Redirects of a tab we navigated ourselves are ignored until it finishes loading (`driven`), otherwise the tabs could chase each other.

**Help popup** (`help.ts` / `help.css`) — `?` opens a centered modal listing all hotkeys from `maps.csv` in a 2-column grid. Escape / click backdrop / `×` closes it.

**Prompt** (`prompt.ts` / `prompt.css`) — reusable inline input popup. `showPrompt(label, initialValue, onConfirm, options?)`; `options` renders a numbered list under the input (typed number highlights its row, click confirms it), used by `wfe` to list the CF7 forms. Used by `ue` (edit URL → current tab) and `uE` (edit URL → new tab). Enter confirms, Escape cancels.

**Scroll** (`scroll.ts`) — physics-based: constant velocity while key held, linear deceleration after keyup via `requestAnimationFrame`. `scrollToTop`/`scrollToBottom` cancel any in-flight animation before calling `window.scrollTo`.

**WhichKey** (`whichkey.ts`) — after typing a prefix key (e.g. `y`, `o`, `v`), a panel appears in the center of the screen after 300 ms (`SHOW_DELAY`; chords typed faster never show it), one key per line (two columns when they don't fit the viewport height), showing all available continuations. Grouped by next character; shows the description if the key is complete, or a `…` indicator if deeper chords exist. Dismissed on Escape or when the chord resolves.

**Tab switcher** (`tabswitcher.ts`) — `tg` opens a visual overlay of all tabs in the current window, each labeled with a hint character. Typing a label activates that tab. `tw` (moveTabToWindow) opens a similar overlay for picking which window to move the current tab to — this uses `picker.ts` / `picker.html` rendered in a popup window via `chrome.windows.create`.

**Projects** (`projects.ts` / `projects.css`) — port of the Quick Tabs Project extension. `tp` opens a command-palette panel of saved tab sets; `ts` opens it straight in "new project" naming mode. Stored in `chrome.storage.local` under `bs-projects` (not `localStorage` — must be shared across sites), same JSON shape as the Quick Tabs export (`{ id, title, items: [{ id, title, url }], updated_at }`), so Ctrl+O import / Ctrl+E backup files interoperate; import merges by `id`. Search fuzzy-matches project titles only (`fuzzyScore` from `historysearch.ts`) — tabs inside projects are not searched. Keys inside the panel: Enter open (replace window), Shift+Enter add to window, Ctrl+Enter new window, Tab/→/← expand/collapse, F2 rename, Ctrl+U replace with current window tabs, Ctrl+A add current tab, Ctrl+L add a URL by hand (mode `addUrl`: URL step, then title prefilled with the host), Del delete (y/n confirm), Ctrl+S save new. Opening goes through background `openProject` (`mode`: `replace` | `keep` | `window`): pinned tabs are never saved nor closed, the tab focused at save time is stored as `active: true` and gets focus on open (falls back to the last tab — matches Quick Tabs, whose imports have no `active`), and tabs already open with a project URL are reused instead of reloaded. Favicons come from the `_favicon` API (`favicon` permission + `web_accessible_resources`), with a letter fallback when page CSP blocks them. Rendering: only the first `ROWS_PAGE` (20) rows get DOM nodes, more are appended on scroll or when the selection moves past them (`renderUpTo`); search input re-renders once per frame (`scheduleRender`), and `onKeydown` flushes it first so Enter acts on current rows; favicons are `loading="lazy"`. content.ts returns early from its keydown handler while the panel is visible — the panel's input handles all keys. The same panel also runs as the toolbar popup (`popup.html` + `popup.ts`, opened by the icon or `Alt+P` via `_execute_action` in `commands`) so it works on New Tab / `chrome://` pages where content scripts can't run; `showProjects(false, () => window.close())` makes hiding close the popup (`sendAndHide` closes it only after the background answers, or a sleeping service worker loses the message), and `popup.html` links the copied `projects.css` with popup-size overrides. Import (Ctrl+O) doesn't work in the popup — Chrome closes popups when the file dialog opens.

**Projects backup** (`native/`) — manual only, all through the native host `native/projects_backup.py` (`chrome.runtime.sendNativeMessage("com.bs.vimium_projects", …)` from background, which always attaches the current `bs-projects`). Every host action starts with `git pull --ff-only` (failure reported as `pullError`, never blocking) and replies with `head`. Ctrl+E: background `backupCheck` → host `{ action: "check", since }` tells whether `projects.json` changed in git since `since` = `bs-projects-synced` (HEAD after this machine's last backup/restore; unknown → "changed" if the file differs from local). Not changed → y/n confirm; changed (another machine pushed) → choice `m` merge (`mergeNewer`: adds git-only projects, newer `updated_at` wins, deletions don't propagate) then backup / `o` overwrite / `n` cancel. Then `backupProjects` → host overwrites `projects.json` in `~/Documents/vimium-tabs` (separate repo; override with `native/install.sh <dir>`, which generates the gitignored `projects_backup.local.sh` wrapper), commits if changed — `bs-projects-dirty` is the list of every edit since the last successful backup (deduped, accumulated across tabs), `commitMessage` turns it into `first (+N more)` plus a `- change` list in the body (max 50), pushes (also retries unpushed commits). On success `bs-projects-synced` = reply `head`; the dirty flag is cleared only when the push succeeded, so Ctrl+E after a failed push retries it (Ctrl+E with nothing dirty → "Nothing to back up"). No host installed (`noHost`) → Ctrl+E downloads the JSON. Ctrl+Shift+E always just downloads (plain export). Ctrl+I: `restoreProjects` → host `{ action: "restore" }` replies with `projects.json` (or `upToDate`; Chrome caps host replies at 1 MB); the panel confirms and merges with `mergeNewer` like `m` (newer `updated_at` wins, so it can't wipe edits not backed up yet), stores `head` as synced, and clears the dirty flag unless something local is ahead of git. `check`/`restore` compare content ignoring `updated_at` (bumped on every open). Unlike Ctrl+O it also works in the popup. Log: `~/.cache/vimium-projects-backup.log`. `native/install.sh` registers the host manifest for Chrome/Chromium/Brave; `allowed_origins` relies on the fixed extension ID `ecpabanjdgnmfemepdgoimbhlbdmmhnh`, which comes from the `key` in `manifest.json` — don't remove or change the key, or the host stops accepting the extension (and chrome.storage data is tied to the ID too).

**Timecode** (`timecode.ts`) — YouTube-specific. `vc` opens a prompt to seek to a `HH:MM:SS` timestamp. `vs` saves the current position with a name prompt. Entries are stored in `localStorage` under `bs-timecodes`, keyed by YouTube video ID, max 30 per video. `ve`/`vi` back up / import through the native host `native/timecodes_backup.py` (`com.bs.vimium_timecodes`, background message `timecodesNative` just forwards the payload), same git flow as Projects backup: `ve` = `check` (pull; did this video's file change in git since `bs-timecodes-synced`?) → if so a m/o/n choice dialog (`showChoice` from `choice.ts`, shared with `wtm`; merge = add remote-only timecodes, local names win) → `backup` writes `~/Documents/youtube-timecodes/<slug>.json` (`{videoId, title, url, timecodes: [{seconds, name}]}`; slug = title transliterated Cyrillic→Latin with the go-scripts `cyr-to-lat` table; an existing file is found by `videoId`, so renamed videos keep their file), commits only that file, pushes. `vi` = `restore`: pull, read every `*.json` in the folder (also the old array export format), merge into localStorage (only adds missing entries; deletions don't propagate). Without the host: plain download / file picker. Log: `~/.cache/vimium-timecodes-backup.log`. `startTimecodeWatcher()` runs a 500ms interval: when `video.currentTime` naturally reaches a saved timecode, the video pauses and a popup appears asking to Continue or Stay. Seeking to a timecode manually (via the list) pre-marks it in `firedSeconds` so the watcher doesn't fire. Seeking backwards more than 3 seconds re-arms timecodes that are now in the future. Timecode entries are deleted with `Delete` key only (not Backspace).

**SEO tools** — `sh` (`seoinfo.ts`) shows a panel with meta title, description, og/twitter tags, and canonical URL. `st` (`seoheadings.ts`) shows the heading structure (h1–h3) as an outline panel. `Srl` (`seorel.ts`) lists every `a[rel]` / `area[rel]` with its rel value, text and href, plus rel badges on the page; clicking a row scrolls to the link and flashes an outline (hidden links are dimmed). `Stl` is the same panel for `target="_blank"` links (badge `_blank · <rel>`, to spot missing `noopener`; rows also show the link's `title` attribute when set). All panels close on Escape or `q`.

**Form ids** (`cf7ids.ts`) — `Sfi` toggles a `#id` badge after every form title in the Contact Form 7 admin list (id from the `post` param of the `a.row-title` link); click copies the id. Escape / `q` / `Sfi` closes.

**Fonts** (`fontlist.ts`) — `Sfnt` opens a panel of the fonts used by visible text, grouped by computed `font-family` stack and sorted by element count. Each row shows the font actually rendered (first family in the stack that is generic, a loaded `@font-face`, or locally installed per a canvas width test), a sample in that font, the stack, and the weights / sizes / styles used. Clicking a row closes the panel, scrolls to the first element and outlines all elements using it for 2s. Below: every `document.fonts` face with weight/style/status. Escape / `q` closes.

**Colors** (`colorlist.ts`) — `Sco` opens a panel with a search input and the colors of visible elements, including `::before` / `::after`, sorted by element count, with where they're used (text, background, gradient, border, shadow, SVG fill / stroke). Colors only declared in the CSS (hover styles, unused theme / plugin rules) are not listed. `oklch()` / `lab()` / `color()` values are converted to sRGB through a canvas pixel. The input owns the keyboard like in `Ia` (content.ts returns early): every space-separated term must match hex / rgb / role; Tab/↓/Ctrl+J next, Shift+Tab/↑/Ctrl+K prev, PgDn/PgUp ±5, Enter (or click) copies the hex and keeps the panel open, Shift+Enter (or the `N el` button) closes it, scrolls to the first element and outlines all of them for 2s (`flashAll` from `fontlist.ts`), Escape closes. Colors inside images and iframes are not listed.

**Color pick** (`colorpick.ts`) — `Scp` (or the `Pick` button in the `Sco` panel) starts a pick mode: the element under the mouse is outlined, a click shows a tooltip with its colors (`elementColors` from `colorlist.ts`, plus the nearest ancestor's background when it has none) and a Copy button for each. The page doesn't get the clicks; the mode stays on until Escape / `q`.

**Text styles** (`textstyles.ts`) — `Scf` uses the same pick mode as `Scp` (`startPick` in `colorpick.ts`): a click copies the element's computed `font-family` (full stack), `font-size`, `font-weight`, `font-style`, `line-height`, `letter-spacing`, `text-transform` and `color` (hex) as one block of CSS and shows it in the tooltip. Everything except family, size and color is left out when it has the default value (`normal` / 400 / `none`).

**Class names** (`classnames.ts`) — `Scl` toggles a badge at the top-left of every visible element that has classes matching one-word / kebab-case / BEM (`block__elem--mod`; other classes and `bs-*` ignored, max 1500 elements). Elements sharing the same corner are merged into one badge (one line each, outer first), badges are nudged down so they don't overlap. Colors: block blue, `__elem` green, `--mod` yellow. Hovering a line outlines the element and shows a tooltip (tag, id, all classes, size); click copies its classes. Escape / `q` / `Scl` closes.

**Link hrefs** (`linkhrefs.ts`) — `Su` toggles a badge with the raw `href` attribute at the top-left of every visible `a[href]` / `area[href]` (max 1500), reusing the `Scl` badge styles and `resolveOverlaps`. Colors: same-host green, external blue, `#anchor` yellow, other schemes (mailto/tel/js) purple. Hover outlines the link and shows a tooltip (resolved URL, text, rel, target); click copies the resolved URL. Escape / `q` / `Su` closes. `Sl` (hint mode `sl`) shows the same details for one picked link: a popup with its full resolved URL that follows the link while scrolling; click copies the URL, Escape / `q` closes.

**Full-page screenshot** (`screenshot.ts`, imported by background) — `Spo` sends `fullScreenshot`; background first scrolls the page to the bottom and back (`preScroll`: starts on-scroll animations and lazy images), then scrolls the tab's top frame one viewport at a time via `chrome.scripting`, `captureVisibleTab` each step (800 ms after each scroll, for animations; Chrome's limit is 2/s), hides fixed/sticky elements after the first frame so headers don't repeat, stitches on an `OffscreenCanvas` (capped at 32000 px tall), restores scroll and saves `<page title>.jpg` to `~/Downloads` through the native host `native/save_screenshot.py` (`com.bs.vimium_screenshot`; `chrome.downloads` would open a save dialog when Chrome's "Ask where to save each file" is on — it's only the fallback without the host). Pages that scroll an inner element instead of the window only get the visible part. A progress box (`pageProgress`) is shown in the page and removed before every capture. If the user switches tabs, capturing waits until the tab is active again. `Spa` (`menuScreenshots`) does this for every same-site link of the main menu (`mainmenu.ts`: `main-menu` / `js-main-menu` as id or class): `capturePages` opens each in a temporary active tab and saves to `~/Downloads/<host without www>/`; closing that tab cancels the rest; the result returns as a `pageToast` message. `Spm` (`menuScreenshotsMobile`) is the same at 350 px width: `chrome.debugger` (`debugger` permission) emulates the size before the page loads and takes the captures (a Chrome window can't be that narrow); files get a ` (mobile)` suffix; pauses are shorter (`MOBILE_PAUSES`: no animations on mobile).

**Install plugin zip** (`wpinstallzip.ts`) — `wai` uploads `~/Documents/plugins-wp/set-atf-email-mu-plugin.zip` (`ATF_EMAIL_ZIP`) on any WP admin page (`wami` does the same with `all-in-one-wp-migration-7-79.zip`, `AIOWM_ZIP`; the path is carried in the sessionStorage state): navigates to `plugin-install.php?tab=upload`, gets the bytes from the native host `native/plugin_zip.py` (`com.bs.vimium_plugin_zip`, background message `pluginZipNative`; serves only `*.zip` inside `~/Documents/plugins-wp`, in 600 KB base64 chunks because of the 1 MB reply cap), puts them into `#pluginzip` via `DataTransfer` and submits. On the `update.php` result page it clicks "Replace current with uploaded" if the plugin exists, then "Activate". Steps survive navigations via `sessionStorage` `bs-wp-install-zip` (120 s max age). After `wami` the installed version is checked again on plugins.php. `wnp` (`wpnewplugin.ts`) is the manual version (opens the file chooser).

**WP Security mu-plugin** (`wpsecurity.ts`) — `wsi` installs `~/Documents/plugins-wp/wp-security.php` into `wp-content/mu-plugins`. It first reads plugins.php (must-use + regular list) and shows a y/n dialog: already there (version) → overwrite, or not there → install. If the same plugin is loaded from another file (or active as a regular plugin) it stops with a toast: two copies would redeclare functions and break the site. Then the `wai` flow runs: `native/plugin_zip.py` wraps the current .php in an installer zip on the fly (`native/mu_installer.php` template; only files in `MU_PLUGINS`, which also sets the minimum WP version, 6.7 here because of `wp_get_wp_version()`), activation copies the file and deletes the installer. At the end the must-use list is read again and the result shown.

**All-in-One WP Migration version guard** (`wpaiowm.ts`) — `wab` / `wat` / `wamcdl` call `checkAiowmVersion()` first: it reads the plugin row on plugins.php (current page, or `fetch` + `DOMParser` from any other admin page), takes the first `\d+(.\d+)+` from `.plugin-version-author-uri` (works in any admin language) and stops with an error toast unless it equals `AIOWM_VERSION` (7.79; `AIOWM_ZIP` is derived from it). Any new action on this plugin must call it first.

**Update site checklist** (`updatesites.ts`) — `Us` toggles a non-modal panel at the top right with the 11 update steps (`wl`, `wab`, `wwu`, `wup`, `wua`, `wwt`, `wsm`, `wvf`, `wfe`, `wat`, `wp`). Clicking a step runs its action through `runAction` in content.ts and turns it green (pressing the hotkey while the panel is open does too); the circle only sets / clears the mark. Green = started, not verified: marked before running because most steps navigate; unmarked if the action returns `false` (All-in-One version guard) or the y/n dialog is cancelled (`showChoice` `onCancel`). State is in `chrome.storage.local` under `bs-update-sites:<host>` (without `www.`; key present = panel open), so it survives navigations and the new tab opened by `wl`. While open, `Us` hides / shows it on the current page only (marks kept; a reload shows it again). Closing (× or `A-x`, `closeUpdateSites`) clears the marks; Escape does not close it.

**Cache check** (`wpcache.ts`) — `wch` opens a popup with three sections (Cloudflare, WP plugin / hosting, browser cache), each with a badge, plus the purge steps in order. Requests the current page (home page from wp-admin) and one same-origin asset twice, logged out (`credentials: omit`): first fills the cache, second shows if it was used. Plugins are found by HTML comment / response header (`PLUGINS` table) and, when logged in, by active rows on plugins.php. Plugins that only drive a hosting cache (Aruba HiSpeed Cache) use `hostHeader` (`x-aruba-cache`). Probes use fetch `cache: 'no-cache'`, not `no-store` (its `Pragma: no-cache` makes Aruba answer BYPASS). `r` checks again, Escape / `q` closes.

**SMTP check** (`wpsmtp.ts`) — `wsm` popup: fetches `plugins.php?plugin_status=mustuse` (ATF Central Email Gateway, `data-slug="atf-central-email-gateway"`) and `plugins.php` (FluentSMTP `fluent-smtp`, WP SMTP `wp-smtp`, WP Mail SMTP `wp-mail-smtp` / `wp-mail-smtp-pro`), shows each as active / inactive / not installed + version, sends a notification. If ATF Email is missing, `i` (or the button) installs it like `wai`. Escape / `q` closes.

**Fill fields** (`fillfields.ts`) — `pfr` fills every field on the page whose `name` (without `[]`) is a row of `random_fields.csv` (`name,value1,value2,…`, bundled at build via `?raw`). One random column is used for the whole page so values belong together; selects / radios with no matching value get one of their real options; checkboxes only on a value match; readonly, file, password, non-rendered / visually hidden text fields and honeypots (`isHoneypot`: by name / id / wrapper class; filling one makes CF7 answer "spam") are skipped, in `pfp` too. `pfp` fills every field regardless of name: `prova`, email `prova@mail.com`, tel `443344` (by type, or by name for plain text inputs), first option of selects / radios; checkboxes untouched.

**Digital** (`digital.ts`) — `dgpl` on `digital.altuofianco.com/maintenance-operations/<id>/edit`: takes comma-separated plugin names from the clipboard (as copied by `wua`), sets `plugin_updated` to "Tutti", fills `plugin_note` and clicks "Save and stay". Clipboard without commas → y/n confirm (single plugin); anything that is not a list → error toast, page untouched. `dgwp` does the same for versions: clipboard `wp,php` (as copied by `wp`) → `wordpress_version` / `php_version`, turns on the three tristate switches (clicks until the hidden `*_val` input is `1`; if one fails → error, no save), then "Save and stay".

**Per-site on/off** (`sites.ts`) — hostnames listed in `chrome.storage.local` `bs-disabled-sites`. On those hosts content.ts ignores every key (keydown/keyup return early; iframes use the top page's host via `location.ancestorOrigins`). `Alt+\` (`toggleSite`) toggles it — on a disabled site it's the only key content.ts still handles; the toolbar icon's right-click menu does the same ("Disable/Enable Vimium on host"). The icon gets an `OFF` badge on disabled tabs; the page shows a toast when the state changes.

**Cookie confirm** (`cookieconfirm.ts`) — `dc` shows a confirmation dialog before deleting all cookies for the current domain and reloading. Prevents accidental logouts.

**Image info** (`imageinfo.ts`) — `Ii` hint mode shows a popup with image dimensions, file size, and MIME type fetched via a `HEAD` request.

**Video quality / fullscreen** (`videoquality.ts`) — `vq` shows a quality picker for the current `<video>` element if it exposes quality levels. `vf` toggles fullscreen (clicks `.ytp-fullscreen-button`, YouTube-specific). `vu`/`vd` adjust playback rate by ±0.25; current rate shown via a toast notification. `vo` places hints on every visible `<video>` element on the page (hint mode `oV`, mirroring `Io` for images); selecting one opens its `currentSrc`/`src` in a new tab via background `navigateTo`, or shows a toast if the source is a `blob:` URL (e.g. YouTube's MSE-backed video has no directly fetchable URL).

**Zoom** — `zw` resets zoom to fit the page width; `zf` resets to 100%; `zi`/`zo` zoom in/out. All send messages to background which calls `chrome.tabs.setZoom`.

**Input focus** — `ie` focuses an input and places cursor at start; `ia` at end; `ic` clears and focuses. These use hint overlays to select the target input/textarea.

**Build** — Vite handles `content.ts` (IIFE, with all CSS inlined). `background.ts` and `picker.ts` are built separately via esbuild in the `closeBundle` hook (Vite's Rollup pipeline can't produce MV3-compatible service workers or popup scripts directly). `manifest.json`, `picker.html`, and icons are copied as-is. `er` hotkey sends `reloadExtension` to the background, which calls `chrome.runtime.reload()` to reload the extension without opening `chrome://extensions`.

## Source files

| File | Purpose |
|------|---------|
| `content.ts` | Keyboard pipeline, action dispatch |
| `background.ts` | Tab/download/navigation API calls (service worker) |
| `picker.ts` + `picker.html` | Popup window for window-pick UI (`W` action) |
| `hints.ts` | All hint modes + hover logic |
| `tabswitcher.ts` | Tab/window picker overlays (`tg`, `tw`) |
| `whichkey.ts` | Prefix key disambiguation panel |
| `scroll.ts` | Physics scroll |
| `scrollsync.ts` | Sync scroll / clicks between two windows (`Ss`), page side + badge |
| `tabsync.ts` | Background side of `Ss`: tab pairs, relay, following to a new page |
| `projects.ts` | Saved tab sets panel (`tp` / `ts`), port of Quick Tabs Project |
| `popup.ts` + `popup.html` | Toolbar popup hosting the projects panel (`Alt+P`) |
| `native/` | Native messaging hosts: Projects + YouTube timecodes backup to git + push, plugin zip reader for `wai`, screenshot saver for `Spo` / `Spa` (`install.sh`) |
| `wpaiowm.ts` | All-in-One WP Migration constants + `checkAiowmVersion()` (version guard) |
| `wpupdatecore.ts` | Updates page: core update (`wwu`) / translations update (`wwt`) |
| `updatesites.ts` | Update-site checklist panel (`Us`) |
| `wpsmtp.ts` | SMTP / ATF Email plugin check popup (`wsm`) |
| `wpcache.ts` | Cloudflare / plugin / browser cache check popup (`wch`) |
| `wpinstallzip.ts` | Upload + activate a plugin zip from disk (`wai`) |
| `wpsecurity.ts` | Install wp-security.php into mu-plugins (`wsi`) |
| `fillfields.ts` | Fill fields with test values from `random_fields.csv` (`pfr`) or "prova" (`pfp`) |
| `digital.ts` | Maintenance operation form on digital.altuofianco.com (`dgpl`, `dgwp`) |
| `timecode.ts` | YouTube timecode save/seek/export/import |
| `videoquality.ts` | Video quality picker + fullscreen + speed |
| `seoinfo.ts` | SEO meta info panel |
| `seoheadings.ts` | Heading structure panel |
| `seorel.ts` | Links-with-rel / target=_blank panels (`Srl`, `Stl`) |
| `fontlist.ts` | Fonts used on the page panel (`Sfnt`) |
| `colorlist.ts` | Used colors panel (`Sco`) |
| `colorpick.ts` | Click an element to see and copy its colors (`Scp`); shared pick mode `startPick` |
| `textstyles.ts` | Click an element to copy its text styles as CSS (`Scf`) |
| `cf7ids.ts` | Form id badges in the Contact Form 7 list (`Sfi`) |
| `classnames.ts` | Class-name badges on page blocks (`Scl`) |
| `linkhrefs.ts` | Link href badges near every `<a>` (`Su`), full URL of one link by hint (`Sl`) |
| `screenshot.ts` | Full-page screenshot stitching (`Spo`, `Spa`; runs in background) |
| `mainmenu.ts` | Page URLs from the site's main menu (for `Spa`) |
| `imageinfo.ts` | Image info popup (dimensions, size, type) |
| `favicon.ts` | Download the site favicon (`Ifd`) |
| `imagelist.ts` | All-images panel (`Ia`) |
| `blocksize.ts` | Block size popup (`bs`) |
| `cookieconfirm.ts` | Delete-cookies confirmation dialog |
| `help.ts` | Keyboard shortcuts popup |
| `prompt.ts` | Reusable input prompt popup |
| `sites.ts` | Per-site on/off list (`bs-disabled-sites`), shared by content + background |
| `toast.ts` | Toast notifications — failures use `showErrorToast` (red, full text, 8 s); `showErrorPopup` for multi-line errors |
| `clipboard.ts` | `writeText()` helper — uses `navigator.clipboard` when available, falls back to `execCommand('copy')` for HTTP pages |
| `maps.csv` | All keybindings (single source of truth) |
| `maps.d.ts` | TypeScript type for CSV import |
