import { showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// Easy Updates Manager → Plugins tab: block updates for the theme-login plugin
// via the bulk action (check its row → "Plugin updates off" → submit), which is
// more reliable than the AJAX Allowed/Blocked toggle. After the reload the page
// is scrolled to the plugin's row.
const PLUGIN = 'altuofianco-theme-login'
const PAGE = 'index.php?page=mpsum-update-options&tab=plugins'
// Survive the navigation to the EUM page / the reload after submit.
const GO_KEY = 'bs-wp-block-updates'
const DONE_KEY = 'bs-wp-block-updates-done'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
const WAIT_MS = 5_000

function isEumPluginsPage(): boolean {
  const p = new URLSearchParams(location.search)
  return /\/wp-admin\/index\.php$/.test(location.pathname)
    && p.get('page') === 'mpsum-update-options' && p.get('tab') === 'plugins'
}

function findCheckbox(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(`input[type="checkbox"][name="checked[]"][value^="${PLUGIN}/"]`)
}

function findRow(): HTMLElement | null {
  return findCheckbox()?.closest('tr')
    ?? document.querySelector<HTMLElement>(`tr#${PLUGIN}`)
}

function isBlocked(row: Element): boolean {
  return !!row.querySelector('button.eum-disabled.eum-active')
}

function scrollToRow(row: HTMLElement): void {
  row.scrollIntoView({ block: 'center' })
  const prev = row.style.outline
  row.style.outline = '3px solid #22c55e'
  setTimeout(() => { row.style.outline = prev }, 2500)
}

// Wait for an element (EUM may render the list late), then run `then`.
function waitFor<T>(find: () => T | null, then: (el: T) => void, onTimeout: () => void): void {
  const started = Date.now()
  const tick = () => {
    const el = find()
    if (el) { then(el); return }
    if (Date.now() - started < WAIT_MS) { setTimeout(tick, 200); return }
    onTimeout()
  }
  tick()
}

function block(): void {
  waitFor(findCheckbox, (checkbox) => {
    const row = checkbox.closest('tr') as HTMLElement | null
    if (row && isBlocked(row)) {
      scrollToRow(row)
      showToast(`${PLUGIN}: updates already blocked`, '')
      return
    }
    const select = document.querySelector<HTMLSelectElement>('#bulk-action-selector-bottom')
      ?? document.querySelector<HTMLSelectElement>('select[name="action2"]')
    if (!select || !Array.from(select.options).some(o => o.value === 'disallow-update-selected')) {
      showToast('Bulk action "Plugin updates off" not found', '')
      return
    }
    // EUM's list isn't always inside a <form> — its JS handles the Apply click.
    const scope: ParentNode = checkbox.form ?? select.form ?? document

    // Only our plugin must be selected; click() so EUM's listeners see it.
    scope.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="checked[]"]')
      .forEach(cb => { if (cb.checked !== (cb === checkbox)) cb.click() })
    if (!checkbox.checked) checkbox.checked = true
    // The top selector wins in WP bulk handling unless it's -1.
    const top = scope.querySelector<HTMLSelectElement>('select[name="action"]')
    if (top && top !== select) top.value = '-1'
    select.value = 'disallow-update-selected'
    select.dispatchEvent(new Event('change', { bubbles: true }))

    const apply = select.parentElement?.querySelector<HTMLElement>(
      'input[type="submit"], button[type="submit"], input[type="button"], button',
    ) ?? document.querySelector<HTMLElement>('#doaction2')
    if (!apply) { showToast('Apply button not found', ''); return }

    // If Apply reloads the page, resumeWpBlockUpdates() finishes the job there;
    // if it's AJAX, wait here until the row shows "Blocked".
    sessionStorage.setItem(DONE_KEY, String(Date.now()))
    showToast(`${PLUGIN}: blocking updates…`, '')
    apply.click()
    const started = Date.now()
    const poll = () => {
      const r = findRow()
      if (r && isBlocked(r)) {
        sessionStorage.removeItem(DONE_KEY)
        scrollToRow(r)
        showToast(`${PLUGIN}: updates blocked`, '')
        return
      }
      if (Date.now() - started < 10_000) { setTimeout(poll, 300); return }
      sessionStorage.removeItem(DONE_KEY)
      if (r) scrollToRow(r)
      showToast(`${PLUGIN}: check status`, '')
    }
    setTimeout(poll, 300)
  }, () => showToast(`${PLUGIN} not found on this page`, ''))
}

function afterSubmit(): void {
  waitFor(findRow, (row) => {
    scrollToRow(row)
    showToast(isBlocked(row) ? `${PLUGIN}: updates blocked` : `${PLUGIN}: check status`, '')
  }, () => showToast(`${PLUGIN} not found after submit`, ''))
}

function takeFresh(key: string): boolean {
  const raw = sessionStorage.getItem(key)
  if (!raw) return false
  sessionStorage.removeItem(key)
  return Date.now() - Number(raw) < MAX_AGE_MS
}

export function blockWpLoginUpdates(): void {
  if (isEumPluginsPage()) { block(); return }
  sessionStorage.setItem(GO_KEY, String(Date.now()))
  location.href = wpAdminUrl(document, location.href, PAGE).href
}

export function resumeWpBlockUpdates(): void {
  if (takeFresh(DONE_KEY)) { afterSubmit(); return }
  if (takeFresh(GO_KEY) && isEumPluginsPage()) block()
}
