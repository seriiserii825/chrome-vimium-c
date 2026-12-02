import { showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// Easy Updates Manager → Plugins tab: block (`wad`) or enable (`wae`) updates
// for the theme-login plugin via the bulk action (check its row → "Plugin
// updates off/on" → submit), which is more reliable than the AJAX
// Allowed/Blocked toggle. After the reload the page is scrolled to the row.
const PLUGIN = 'altuofianco-theme-login'
const PAGE = 'index.php?page=mpsum-update-options&tab=plugins'
// Survive the navigation to the EUM page / the reload after submit.
const GO_KEY = 'bs-wp-block-updates'
const DONE_KEY = 'bs-wp-block-updates-done'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
const WAIT_MS = 5_000

type Mode = 'block' | 'enable'
const MODES: Record<Mode, { action: string, label: string, doing: string, done: string, already: string }> = {
  block: {
    action: 'disallow-update-selected', label: 'Plugin updates off',
    doing: 'blocking updates…', done: 'updates blocked', already: 'updates already blocked',
  },
  enable: {
    action: 'allow-update-selected', label: 'Plugin updates on',
    doing: 'enabling updates…', done: 'updates enabled', already: 'updates already enabled',
  },
}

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

// The row is in the state `mode` wants.
function isDone(row: Element, mode: Mode): boolean {
  return mode === 'block' ? isBlocked(row) : !isBlocked(row)
}

function run(mode: Mode): void {
  const m = MODES[mode]
  waitFor(findCheckbox, (checkbox) => {
    const row = checkbox.closest('tr') as HTMLElement | null
    if (row && isDone(row, mode)) {
      scrollToRow(row)
      showToast(`${PLUGIN}: ${m.already}`, '')
      return
    }
    const select = document.querySelector<HTMLSelectElement>('#bulk-action-selector-bottom')
      ?? document.querySelector<HTMLSelectElement>('select[name="action2"]')
    if (!select || !Array.from(select.options).some(o => o.value === m.action)) {
      showToast(`Bulk action "${m.label}" not found`, '')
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
    select.value = m.action
    select.dispatchEvent(new Event('change', { bubbles: true }))

    const apply = select.parentElement?.querySelector<HTMLElement>(
      'input[type="submit"], button[type="submit"], input[type="button"], button',
    ) ?? document.querySelector<HTMLElement>('#doaction2')
    if (!apply) { showToast('Apply button not found', ''); return }

    // If Apply reloads the page, resumeWpBlockUpdates() finishes the job there;
    // if it's AJAX, wait here until the row shows the new state.
    sessionStorage.setItem(DONE_KEY, stamp(mode))
    showToast(`${PLUGIN}: ${m.doing}`, '')
    apply.click()
    const started = Date.now()
    const poll = () => {
      const r = findRow()
      if (r && isDone(r, mode)) {
        sessionStorage.removeItem(DONE_KEY)
        scrollToRow(r)
        showToast(`${PLUGIN}: ${m.done}`, '')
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

function afterSubmit(mode: Mode): void {
  waitFor(findRow, (row) => {
    scrollToRow(row)
    showToast(isDone(row, mode) ? `${PLUGIN}: ${MODES[mode].done}` : `${PLUGIN}: check status`, '')
  }, () => showToast(`${PLUGIN} not found after submit`, ''))
}

function stamp(mode: Mode): string {
  return JSON.stringify({ t: Date.now(), mode })
}

// The mode stored under `key` if it's fresh (the key is removed either way).
function takeFresh(key: string): Mode | null {
  const raw = sessionStorage.getItem(key)
  if (!raw) return null
  sessionStorage.removeItem(key)
  try {
    const { t, mode } = JSON.parse(raw) as { t: number, mode: Mode }
    return Date.now() - t < MAX_AGE_MS && mode in MODES ? mode : null
  } catch { return null }
}

function start(mode: Mode): void {
  if (isEumPluginsPage()) { run(mode); return }
  sessionStorage.setItem(GO_KEY, stamp(mode))
  location.href = wpAdminUrl(document, location.href, PAGE).href
}

export function blockWpLoginUpdates(): void { start('block') }
export function enableWpLoginUpdates(): void { start('enable') }

export function resumeWpBlockUpdates(): void {
  const done = takeFresh(DONE_KEY)
  if (done) { afterSubmit(done); return }
  const go = takeFresh(GO_KEY)
  if (go && isEumPluginsPage()) run(go)
}
