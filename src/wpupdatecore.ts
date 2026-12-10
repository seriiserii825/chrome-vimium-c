import { showChoice } from './choice'
import { showToast } from './toast'
import { markUpdateStep } from './updatesites'
import { wpAdminUrl } from './wpphp'

// Dashboard → Updates (update-core.php):
//  wwu — press "Update to version X" (form action do-core-upgrade; the
//        "Re-install version X" form uses do-core-reinstall and is skipped).
//  wwt — press "Update translations" (form action do-translation-upgrade).
// Both ask y / n before pressing (n, Escape or q = stay on the page).
const PAGE = 'update-core.php'
// Survives the navigation to update-core.php.
const STORAGE_KEY = 'bs-wp-update-core'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
const WAIT_MS = 5_000

type Mode = 'core' | 'translations'

const TARGETS: Record<Mode, { selector: string; label: string; none: string }> = {
  core: {
    selector: 'form[action*="do-core-upgrade"] input[type="submit"][name="upgrade"]',
    label: 'WordPress core',
    none: 'WordPress is up to date (no core update button)',
  },
  translations: {
    selector: 'form[action*="do-translation-upgrade"] input[type="submit"][name="upgrade"]',
    label: 'translations',
    none: 'Translations are up to date (no update translations button)',
  },
}

function isUpdateCorePage(): boolean {
  return /\/wp-admin\/update-core\.php$/.test(location.pathname)
}

function run(mode: Mode): void {
  const { selector, label, none } = TARGETS[mode]
  const started = Date.now()
  const tick = () => {
    const button = document.querySelector<HTMLInputElement>(selector)
    if (!button) {
      if (Date.now() - started < WAIT_MS) { setTimeout(tick, 200); return }
      showToast(none, '')
      return
    }
    button.scrollIntoView({ block: 'center' })
    showChoice(`Update ${label}: "${button.value}"?`, [
      { key: 'y', label: 'Yes', run: () => { showToast(`Updating ${label}…`, ''); button.click() } },
      { key: 'n', label: 'No', run: () => {} },
    ], () => { markUpdateStep(mode === 'core' ? 'updateWpCore' : 'updateWpTranslations', false) })
  }
  tick()
}

function start(mode: Mode): void {
  if (isUpdateCorePage()) { run(mode); return }
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ mode, at: Date.now() }))
  location.href = wpAdminUrl(document, location.href, PAGE).href
}

export function updateWpCore(): void { start('core') }
export function updateWpTranslations(): void { start('translations') }

export function resumeWpUpdateCore(): void {
  if (window !== window.top) return
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  try {
    const { mode, at } = JSON.parse(raw) as { mode: Mode; at: number }
    if (Date.now() - at < MAX_AGE_MS && isUpdateCorePage() && mode in TARGETS) run(mode)
  } catch { /* ignore malformed state */ }
}
