import { showChoice } from './choice'
import { showToast } from './toast'
import { wpAdminUrl } from './wpphp'

const PLUGIN = 'fluent-smtp'
const PLUGIN_NAME = 'FluentSMTP'
// Survives the navigation to plugins.php and the reload after deactivation.
const STORAGE_KEY = 'bs-wp-fluent-delete'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000

function save(): void {
  sessionStorage.setItem(STORAGE_KEY, String(Date.now()))
}

function take(): boolean {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return false
  sessionStorage.removeItem(STORAGE_KEY)
  return Date.now() - Number(raw) < MAX_AGE_MS
}

function isPluginsPage(): boolean {
  return /\/wp-admin\/plugins\.php$/.test(location.pathname)
}

// Active plugin: deactivate first (page reloads), then delete on the next load.
// WordPress asks to confirm the delete itself and removes the row via AJAX.
function step(): void {
  const deactivate = document.getElementById(`deactivate-${PLUGIN}`)
  if (deactivate) {
    save()
    showToast(`Deactivating ${PLUGIN_NAME}…`, '')
    deactivate.click()
    return
  }
  const del = document.getElementById(`delete-${PLUGIN}`)
  if (!del) { showToast(`${PLUGIN_NAME} not installed`, ''); return }
  del.click()
}

function start(): void {
  if (isPluginsPage()) { step(); return }
  save()
  location.href = wpAdminUrl(document, location.href, 'plugins.php').href
}

// Asked once up front; the deactivate → reload → delete chain then runs without asking again.
export function deleteFluentSmtp(): void {
  showChoice(`Deactivate + delete ${PLUGIN_NAME} on ${location.hostname}?`, [
    { key: 'y', label: 'Delete', run: start },
    { key: 'n', label: 'Cancel', run: () => {} },
  ])
}

export function resumeFluentSmtpDelete(): void {
  if (take() && isPluginsPage()) step()
}
