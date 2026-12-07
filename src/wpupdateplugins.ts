import { showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// Dashboard → Updates: select all plugins (bottom "select all") and press
// "Update plugins" (#upgrade-plugins-2).
const PAGE = 'update-core.php'
// Survives the navigation to update-core.php.
const STORAGE_KEY = 'bs-wp-update-plugins'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
const WAIT_MS = 5_000
// Set right before "Update plugins" is pressed: the result page then copies the
// updated plugin names by itself once the update log iframe has finished.
const COPY_KEY = 'bs-wp-update-plugins-copy'
const COPY_MAX_AGE_MS = 60_000
const LOG_TIMEOUT_MS = 15 * 60_000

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
    sessionStorage.setItem(COPY_KEY, String(Date.now()))
    button.click()
  }
  tick()
}

// After the update, update-core.php?action=do-plugin-upgrade shows the log in a
// same-origin iframe (update.php?action=update-selected). Lines look like
// "Aggiornamento del plugin <Name> (1/7) in corso" / "Updating Plugin <Name> (1/7)".
const NAME_RES = [
  /Aggiornamento del plugin\s+(.+?)\s+\(\d+\/\d+\)/i,
  /Updating plugin\s+(.+?)\s+\(\d+\/\d+\)/i,
]

function isUpdateLogFrame(): boolean {
  return /\/wp-admin\/update\.php$/.test(location.pathname)
    && new URLSearchParams(location.search).get('action') === 'update-selected'
}

function isUpgradeResultPage(): boolean {
  return isUpdateCorePage() && new URLSearchParams(location.search).get('action') === 'do-plugin-upgrade'
}

function updateLogText(): string | null {
  if (isUpdateLogFrame()) return document.body?.textContent ?? ''
  if (!isUpgradeResultPage()) return null
  let text = ''
  document.querySelectorAll<HTMLIFrameElement>('iframe').forEach(frame => {
    try { text += '\n' + (frame.contentDocument?.body?.textContent ?? '') } catch { /* cross-origin */ }
  })
  return text
}

function notify(message: string): void {
  showToast(message, '')
  chrome.runtime.sendMessage({ type: 'notify', message, payload: { title: `WP plugins · ${location.host}` } }).catch(() => {})
}

// navigator.clipboard rejects when the document isn't focused (e.g. key pressed
// in the top page while focus sits in the iframe): fall back to execCommand.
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

function copyUpdatedPluginNames(text: string): void {
  const names: string[] = []
  // textContent has no line breaks between blocks: scan the whole text.
  for (const re of NAME_RES) {
    const g = new RegExp(re.source, 'gi')
    let m: RegExpExecArray | null
    while ((m = g.exec(text))) {
      const name = m[1].replace(/\s+/g, ' ').trim()
      if (!names.includes(name)) names.push(name)
    }
    if (names.length) break
  }
  if (names.length === 0) { notify('No updated plugin names found (log still loading?)'); return }
  const out = names.join(', ')
  copy(out).then(() => notify(`Copied: ${out}`), () => notify(`Could not copy: ${out}`))
}

const DONE_RE = /Tutti gli aggiornamenti sono stati completati|All updates have been completed/i

// Wait until the log iframe has finished (completion line or iframe fully loaded), then copy.
function copyWhenLogDone(): void {
  const started = Date.now()
  showToast('Updating plugins… names will be copied when done', '')
  const tick = () => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[src*="update.php"]')
    let doc: Document | null = null
    try { doc = frame?.contentDocument ?? null } catch { /* cross-origin */ }
    const text = doc?.body?.textContent ?? ''
    const finished = DONE_RE.test(text) || (doc?.readyState === 'complete' && doc.location.href !== 'about:blank' && text.trim() !== '')
    if (finished) { copyUpdatedPluginNames(text); return }
    if (Date.now() - started > LOG_TIMEOUT_MS) { notify('Plugin update log did not finish; press wua to copy names'); return }
    setTimeout(tick, 500)
  }
  tick()
}

export function updateWpPlugins(): void {
  const log = updateLogText()
  if (log !== null) { copyUpdatedPluginNames(log); return }
  if (isUpdateCorePage()) { update(); return }
  sessionStorage.setItem(STORAGE_KEY, String(Date.now()))
  location.href = wpAdminUrl(document, location.href, PAGE).href
}

export function resumeWpUpdatePlugins(): void {
  if (window !== window.top) return
  const copyRaw = sessionStorage.getItem(COPY_KEY)
  if (copyRaw && isUpgradeResultPage()) {
    sessionStorage.removeItem(COPY_KEY)
    if (Date.now() - Number(copyRaw) < COPY_MAX_AGE_MS) copyWhenLogDone()
  }
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  if (Date.now() - Number(raw) < MAX_AGE_MS && isUpdateCorePage()) update()
}
