import { showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// Dashboard → Updates: copy the names of the plugins about to be updated (from
// #update-plugins-table), then select all plugins and press "Update plugins"
// (#upgrade-plugins-2). When the updates finish, open plugins.php.
const PAGE = 'update-core.php'
// Survives the navigation to update-core.php.
const STORAGE_KEY = 'bs-wp-update-plugins'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
const WAIT_MS = 5_000
// Set when "Update plugins" is pressed: once the updates finish, go to plugins.php.
const DONE_KEY = 'bs-wp-update-plugins-done'
// Updating many plugins can take minutes.
const DONE_MAX_AGE_MS = 15 * 60_000

function isUpdateCorePage(): boolean {
  return /\/wp-admin\/update-core\.php$/.test(location.pathname)
}

function notify(message: string, isError = false): void {
  showToast(message, '', isError)
  chrome.runtime.sendMessage({ type: 'notify', message, payload: { title: `WP plugins · ${location.host}` } }).catch(() => {})
}

// navigator.clipboard rejects when the document isn't focused: fall back to execCommand.
async function copy(text: string): Promise<void> {
  try {
    if (!navigator.clipboard) throw new Error('no clipboard')
    await navigator.clipboard.writeText(text)
  } catch {
    const el = document.createElement('textarea')
    el.value = text
    el.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.documentElement.appendChild(el)
    el.select()
    try {
      if (!document.execCommand('copy')) throw new Error('Could not copy text')
    } finally {
      el.remove()
    }
  }
}

// Rows without a checkbox (e.g. "doesn't work with your PHP version") are not
// updated, so they are skipped.
function pluginNames(boxes: Iterable<HTMLInputElement>): string[] {
  const names: string[] = []
  for (const cb of boxes) {
    const strong = cb.closest('tr')?.querySelector('.plugin-title strong')
    const name = strong?.textContent?.replace(/\s+/g, ' ').trim()
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

function update(): void {
  const started = Date.now()
  const tick = async () => {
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
    const boxes = Array.from(form?.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="checked[]"]') ?? [])
    boxes.forEach(cb => { cb.checked = true })
    if (boxes.length === 0) { showToast('No plugins to update', ''); return }
    const names = pluginNames(boxes)
    if (names.length) {
      const out = names.join(', ')
      // Copy before submitting: the navigation would cut the clipboard write short.
      await copy(out).then(() => notify(`Copied: ${out}`), () => notify(`Could not copy: ${out}`, true))
    }
    button.scrollIntoView({ block: 'center' })
    showToast(`Updating ${boxes.length} plugin(s)…`, '')
    sessionStorage.setItem(DONE_KEY, String(Date.now()))
    button.click()
  }
  void tick()
}

export function updateWpPlugins(): void {
  if (isUpdateCorePage()) { update(); return }
  sessionStorage.setItem(STORAGE_KEY, String(Date.now()))
  location.href = wpAdminUrl(document, location.href, PAGE).href
}

// update-core.php?action=do-plugin-upgrade runs the updates inside an iframe
// (update.php?action=update-selected); its load event fires when all are done.
function goToPluginsWhenDone(): void {
  const iframe = document.querySelector<HTMLIFrameElement>('.wrap iframe[src*="update.php"]')
  if (!iframe) return
  let fired = false
  const done = () => {
    if (fired) return
    fired = true
    const doc = iframe.contentDocument
    if (doc?.querySelector('.error, .notice-error')) {
      notify('Plugin updates finished with errors — staying on this page', true)
      return
    }
    notify('Plugin updates done → Plugins page')
    setTimeout(() => { location.href = wpAdminUrl(document, location.href, 'plugins.php').href }, 800)
  }
  iframe.addEventListener('load', done)
  const doc = iframe.contentDocument
  if (doc && doc.readyState === 'complete' && doc.location.href !== 'about:blank') done()
}

export function resumeWpUpdatePlugins(): void {
  if (window !== window.top) return
  const doneRaw = sessionStorage.getItem(DONE_KEY)
  if (doneRaw && isUpdateCorePage() && new URLSearchParams(location.search).get('action') === 'do-plugin-upgrade') {
    sessionStorage.removeItem(DONE_KEY)
    if (Date.now() - Number(doneRaw) < DONE_MAX_AGE_MS) goToPluginsWhenDone()
    return
  }
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  if (Date.now() - Number(raw) < MAX_AGE_MS && isUpdateCorePage()) update()
}
