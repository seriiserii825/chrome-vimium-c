import { showErrorToast, showToast } from './toast'
import { showChoice } from './choice'
import { wpAdminUrl } from './wpphp'
import { AIOWM_NAME as PLUGIN_NAME, AIOWM_PLUGIN as PLUGIN, checkAiowmVersion } from './wpaiowm'
// Survives the navigations: export page → plugins.php → activation reload → export page.
const STORAGE_KEY = 'bs-wp-backup'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000

// export: open the export page and start the backup.
// activate: on plugins.php, activate the plugin, then continue with export.
// `activated` stops a loop when the export page is still missing after activation.
type Pending = { step: 'export' | 'activate', activated?: boolean }

function save(pending: Pending): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...pending, at: Date.now() }))
}

function take(): Pending | null {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return null
  sessionStorage.removeItem(STORAGE_KEY)
  try {
    const data = JSON.parse(raw) as Pending & { at: number }
    return Date.now() - data.at < MAX_AGE_MS ? data : null
  } catch {
    return null
  }
}

function isExportPage(): boolean {
  return /\/wp-admin\/admin\.php$/.test(location.pathname)
    && new URLSearchParams(location.search).get('page') === 'ai1wm_export'
}

function isPluginsPage(): boolean {
  return /\/wp-admin\/plugins\.php$/.test(location.pathname)
}

function goTo(page: string, pending: Pending): void {
  save(pending)
  location.href = wpAdminUrl(document, location.href, page).href
}

// The export can take minutes; give up after this long.
const DONE_WAIT_MS = 30 * 60_000

// When the export finishes, ai1wm shows a modal with a "Download" link: ask what to do with it.
// a = click it (download now), m = manual (`wamcdl`: backups page → copy the link), n = nothing.
function askOnDone(manual: () => void): void {
  const find = (): HTMLAnchorElement | null =>
    document.querySelector<HTMLAnchorElement>('a.ai1wm-button-download[href]')
  const ask = (link: HTMLAnchorElement): void => {
    showChoice(`${PLUGIN_NAME}: backup done — download?`, [
      { key: 'a', label: 'auto (download now)', run: () => link.click() },
      { key: 'm', label: 'manual (copy link)', run: manual },
      { key: 'n', label: 'nothing', run: () => {} },
    ])
  }
  const ready = find()
  if (ready) { ask(ready); return }
  const observer = new MutationObserver(() => {
    const link = find()
    if (!link) return
    stop()
    ask(link)
  })
  const timer = setTimeout(() => stop(), DONE_WAIT_MS)
  function stop(): void { observer.disconnect(); clearTimeout(timer) }
  observer.observe(document.body, { childList: true, subtree: true })
}

// "Esporta su" → "File": starts the export to a downloadable file.
// No export form = plugin inactive (WordPress shows "not allowed" instead) → activate it first.
function exportToFile(activated: boolean, manual: () => void): void {
  const file = document.getElementById('ai1wm-export-file')
  if (!file) {
    if (activated) { showErrorToast(`${PLUGIN_NAME} export not found`, ''); return }
    showToast(`${PLUGIN_NAME} inactive — activating…`, '')
    goTo('plugins.php', { step: 'activate' })
    return
  }
  document.querySelector<HTMLElement>('.ai1wm-button-export .ai1wm-button-main')?.click()
  file.click()
  askOnDone(manual)
}

function activate(): void {
  const activateLink = document.getElementById(`activate-${PLUGIN}`)
  if (activateLink) {
    save({ step: 'export', activated: true })
    activateLink.click()
    return
  }
  if (document.getElementById(`deactivate-${PLUGIN}`)) {
    goTo('admin.php?page=ai1wm_export', { step: 'export', activated: true })
    return
  }
  showErrorToast(`${PLUGIN_NAME} not installed`, '')
}

// false = the version check failed, nothing was started.
// `manual`: run when "manual" is picked after the backup (content.ts passes `wamcdl`).
export async function makeWpBackup(manual: () => void): Promise<boolean> {
  if (!await checkAiowmVersion()) return false
  if (isExportPage()) { exportToFile(false, manual); return true }
  goTo('admin.php?page=ai1wm_export', { step: 'export' })
  return true
}

export function resumeWpBackup(manual: () => void): void {
  const pending = take()
  if (!pending) return
  if (pending.step === 'activate') {
    if (isPluginsPage()) activate()
  } else if (isExportPage()) {
    exportToFile(!!pending.activated, manual)
  } else if (pending.activated && isPluginsPage()) {
    // After activation WordPress reloads plugins.php: go on to export.
    // Any other page (e.g. bounced to wp-login.php) drops the request — no redirect loop.
    showToast(`${PLUGIN_NAME} activated`, '')
    goTo('admin.php?page=ai1wm_export', { step: 'export', activated: true })
  }
}
