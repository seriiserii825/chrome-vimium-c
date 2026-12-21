import { showChoice } from './choice'
import { showErrorToast, showToast } from './toast'
import { wpAdminUrl } from './wpphp'

const PLUGIN = 'wp-file-manager'
const PLUGIN_NAME = 'WP File Manager'
// Admin page the plugin registers (see admin.php?page=wp_file_manager).
const ADMIN_PAGE = 'admin.php?page=wp_file_manager'
// WP.org directory search that lists the plugin (selected by data-slug below).
const SEARCH_PAGE = 'plugin-install.php?s=file+manager&tab=search&type=term'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000

/* ------------------------------------------------------------------ install */

// Installing the plugin runs via AJAX, so it can take a while before the
// "Attiva" button appears in place of "Installa ora".
const INSTALL_WAIT_MS = 60_000
// Survives: search page → (AJAX install) → activation navigation to plugins.php.
const INSTALL_KEY = 'bs-wp-fm-install'

// search: on plugin-install.php, install then activate the plugin.
// gotoPlugin: after activation lands on plugins.php, open the plugin's page.
type Install = { step: 'search' | 'gotoPlugin' }

function saveInstall(pending: Install): void {
  sessionStorage.setItem(INSTALL_KEY, JSON.stringify({ ...pending, at: Date.now() }))
}

function takeInstall(): Install | null {
  const raw = sessionStorage.getItem(INSTALL_KEY)
  if (!raw) return null
  sessionStorage.removeItem(INSTALL_KEY)
  try {
    const data = JSON.parse(raw) as Install & { at: number }
    return Date.now() - data.at < MAX_AGE_MS ? data : null
  } catch {
    return null
  }
}

function isInstallPage(): boolean {
  return /\/wp-admin\/plugin-install\.php$/.test(location.pathname)
}

function isPluginsPage(): boolean {
  return /\/wp-admin\/plugins\.php$/.test(location.pathname)
}

function installNow(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`a.install-now[data-slug="${PLUGIN}"]`)
}

function activateNow(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`a.activate-now[data-slug="${PLUGIN}"]`)
}

// Click "Attiva" (activate-now) — WordPress navigates to plugins.php. Remember
// to open the plugin page once that load finishes.
function clickActivate(button: HTMLElement): void {
  saveInstall({ step: 'gotoPlugin' })
  showToast(`Activating ${PLUGIN_NAME}…`, '')
  button.click()
}

// After "Installa ora" is clicked WordPress installs via AJAX and swaps the same
// button for "Attiva"; poll for it, then activate.
function waitThenActivate(): void {
  const started = Date.now()
  const tick = () => {
    const activate = activateNow()
    if (activate) { clickActivate(activate); return }
    if (Date.now() - started < INSTALL_WAIT_MS) { setTimeout(tick, 300); return }
    showErrorToast(`${PLUGIN_NAME} install timed out`, '')
  }
  tick()
}

function installStep(): void {
  const install = installNow()
  if (install) {
    showToast(`Installing ${PLUGIN_NAME}…`, '')
    install.click()
    waitThenActivate()
    return
  }
  const activate = activateNow()
  if (activate) { clickActivate(activate); return }
  // Neither button: the plugin is likely already installed and active — open it.
  showToast(`${PLUGIN_NAME} already installed`, '')
  location.href = wpAdminUrl(document, location.href, ADMIN_PAGE).href
}

export function installFileManager(): void {
  if (isInstallPage()) { installStep(); return }
  saveInstall({ step: 'search' })
  location.href = wpAdminUrl(document, location.href, SEARCH_PAGE).href
}

export function resumeFileManagerInstall(): void {
  const pending = takeInstall()
  if (!pending) return
  if (pending.step === 'search') {
    if (isInstallPage()) installStep()
  } else if (pending.step === 'gotoPlugin' && isPluginsPage()) {
    // Any other page (e.g. bounced to wp-login.php) drops the request.
    showToast(`${PLUGIN_NAME} activated`, '')
    location.href = wpAdminUrl(document, location.href, ADMIN_PAGE).href
  }
}

/* ------------------------------------------------------------------- delete */

// Survives the navigation to plugins.php and the reload after deactivation.
const DELETE_KEY = 'bs-wp-fm-delete'

function saveDelete(): void {
  sessionStorage.setItem(DELETE_KEY, String(Date.now()))
}

function takeDelete(): boolean {
  const raw = sessionStorage.getItem(DELETE_KEY)
  if (!raw) return false
  sessionStorage.removeItem(DELETE_KEY)
  return Date.now() - Number(raw) < MAX_AGE_MS
}

// Active plugin: deactivate first (page reloads), then delete on the next load.
// WordPress asks to confirm the delete itself and removes the row via AJAX.
function deleteStep(): void {
  const deactivate = document.getElementById(`deactivate-${PLUGIN}`)
  if (deactivate) {
    saveDelete()
    showToast(`Deactivating ${PLUGIN_NAME}…`, '')
    deactivate.click()
    return
  }
  const del = document.getElementById(`delete-${PLUGIN}`)
  if (!del) { showErrorToast(`${PLUGIN_NAME} not installed`, ''); return }
  del.click()
}

function startDelete(): void {
  if (isPluginsPage()) { deleteStep(); return }
  saveDelete()
  location.href = wpAdminUrl(document, location.href, 'plugins.php').href
}

// Asked once up front; the deactivate → reload → delete chain then runs without asking again.
export function deleteFileManager(): void {
  showChoice(`Deactivate + delete ${PLUGIN_NAME} on ${location.hostname}?`, [
    { key: 'y', label: 'Delete', run: startDelete },
    { key: 'n', label: 'Cancel', run: () => {} },
  ])
}

export function resumeFileManagerDelete(): void {
  if (takeDelete() && isPluginsPage()) deleteStep()
}
