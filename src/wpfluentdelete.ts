import { showChoice } from './choice'
import { showErrorToast, showToast } from './toast'
import { wpAdminUrl } from './wpphp'

const PLUGIN_SLUGS = ['fluent-smtp', 'fluentsmtp']
const PLUGIN_FILE = 'fluent-smtp/fluent-smtp.php'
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

// The slug in the link ids is `fluent-smtp` when WordPress has wordpress.org
// data for the plugin, else `fluentsmtp` (from the plugin name): check both,
// plus the plugin file in case the id is something else.
function rowLink(action: 'deactivate' | 'delete'): HTMLElement | null {
  return document.querySelector<HTMLElement>([
    ...PLUGIN_SLUGS.map(slug => `a#${action}-${slug}`),
    `tr[data-plugin="${PLUGIN_FILE}"] .row-actions .${action} a`,
  ].join(', '))
}

// Active plugin: deactivate first (page reloads), then delete on the next load.
// WordPress asks to confirm the delete itself and removes the row via AJAX.
function step(): void {
  const deactivate = rowLink('deactivate')
  if (deactivate) {
    save()
    showToast(`Deactivating ${PLUGIN_NAME}…`, '')
    deactivate.click()
    return
  }
  const del = rowLink('delete')
  if (!del) { showErrorToast(`${PLUGIN_NAME} not installed`, ''); return }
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
