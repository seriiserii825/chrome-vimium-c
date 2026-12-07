import { showToast } from './toast'
import { writeText } from './clipboard'
import { wpAdminUrl } from './wpphp'

// Dashboard → Updates: select all plugins (bottom "select all") and press
// "Update plugins" (#upgrade-plugins-2).
const PAGE = 'update-core.php'
// Survives the navigation to update-core.php.
const STORAGE_KEY = 'bs-wp-update-plugins'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
const WAIT_MS = 5_000

function isUpdateCorePage(): boolean {
  return /\/wp-admin\/update-core\.php$/.test(location.pathname)
}

function update(): void {
  const started = Date.now()
  const tick = () => {
    const selectAll = document.querySelector<HTMLInputElement>('#plugins-select-all-2')
      ?? document.querySelector<HTMLInputElement>('#plugins-select-all')
    const button = document.querySelector<HTMLInputElement>('#upgrade-plugins-2')
      ?? document.querySelector<HTMLInputElement>('#upgrade-plugins')
    if (!selectAll || !button) {
      if (Date.now() - started < WAIT_MS) { setTimeout(tick, 200); return }
      showToast('All plugins are up to date (no plugin updates form)', '')
      return
    }
    // click() so WP's JS ticks every plugin checkbox.
    if (!selectAll.checked) selectAll.click()
    const form = button.form
    const boxes = form?.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="checked[]"]') ?? []
    boxes.forEach(cb => { cb.checked = true })
    if (boxes.length === 0) { showToast('No plugins to update', ''); return }
    button.scrollIntoView({ block: 'center' })
    showToast(`Updating ${boxes.length} plugin(s)…`, '')
    button.click()
  }
  tick()
}

// After the update, update-core.php?action=do-plugin-upgrade shows the log in a
// same-origin iframe (update.php?action=update-selected). Lines look like
// "Aggiornamento del plugin <Name> (1/7) in corso" / "Updating Plugin <Name> (1/7)".
const NAME_RES = [
  /^\s*Aggiornamento del plugin (.+) \(\d+\/\d+\)/,
  /^\s*Updating [Pp]lugin (.+) \(\d+\/\d+\)/,
]

function isUpdateLogFrame(): boolean {
  return /\/wp-admin\/update\.php$/.test(location.pathname)
    && new URLSearchParams(location.search).get('action') === 'update-selected'
}

function updateLogText(): string | null {
  if (isUpdateLogFrame()) return document.body?.innerText ?? ''
  if (!isUpdateCorePage() || new URLSearchParams(location.search).get('action') !== 'do-plugin-upgrade') return null
  const frame = document.querySelector<HTMLIFrameElement>('.wrap iframe[src*="update.php"], iframe[src*="update.php"]')
  try {
    return frame?.contentDocument?.body?.innerText ?? ''
  } catch {
    return ''
  }
}

function copyUpdatedPluginNames(text: string): void {
  const names: string[] = []
  for (const line of text.split(/\r?\n/)) {
    for (const re of NAME_RES) {
      const m = line.match(re)
      if (m && !names.includes(m[1].trim())) { names.push(m[1].trim()); break }
    }
  }
  if (names.length === 0) { showToast('No updated plugin names found (log still loading?)', ''); return }
  const out = names.join(', ')
  writeText(out).then(() => showToast(out), () => showToast('Could not copy', ''))
}

export function updateWpPlugins(): void {
  const log = updateLogText()
  if (log !== null) { copyUpdatedPluginNames(log); return }
  if (isUpdateCorePage()) { update(); return }
  sessionStorage.setItem(STORAGE_KEY, String(Date.now()))
  location.href = wpAdminUrl(document, location.href, PAGE).href
}

export function resumeWpUpdatePlugins(): void {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  if (Date.now() - Number(raw) < MAX_AGE_MS && isUpdateCorePage()) update()
}
