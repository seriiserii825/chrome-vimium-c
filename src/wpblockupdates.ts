import { showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// Easy Updates Manager → Plugins tab: set "Blocked" for the theme-login plugin.
const PLUGIN = 'altuofianco-theme-login'
const PAGE = 'index.php?page=mpsum-update-options&tab=plugins'
// Survives the navigation to the EUM page.
const STORAGE_KEY = 'bs-wp-block-updates'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
const WAIT_MS = 5_000

function isEumPluginsPage(): boolean {
  const p = new URLSearchParams(location.search)
  return /\/wp-admin\/index\.php$/.test(location.pathname)
    && p.get('page') === 'mpsum-update-options' && p.get('tab') === 'plugins'
}

function findWrapper(): Element | null {
  const input = document.querySelector(`input[name^="plugins[${PLUGIN}/"]`)
  if (input) return input.closest('.toggle-wrapper')
  const btn = document.querySelector(`.eum-toggle-button[data-checked^="${PLUGIN}/"]`)
  return btn?.closest('.toggle-wrapper') ?? null
}

function block(): void {
  const started = Date.now()
  const tick = () => {
    const wrapper = findWrapper()
    if (!wrapper) {
      if (Date.now() - started < WAIT_MS) { setTimeout(tick, 200); return }
      showToast(`${PLUGIN} not found on this page`, '')
      return
    }
    const blocked = wrapper.querySelector<HTMLButtonElement>('button.eum-disabled')
    if (!blocked) { showToast('Blocked button not found', ''); return }
    blocked.scrollIntoView({ block: 'center' })
    if (blocked.classList.contains('eum-active')) {
      showToast(`${PLUGIN}: updates already blocked`, '')
      return
    }
    blocked.click()
    showToast(`${PLUGIN}: updates blocked`, '')
  }
  tick()
}

export function blockWpLoginUpdates(): void {
  if (isEumPluginsPage()) { block(); return }
  sessionStorage.setItem(STORAGE_KEY, String(Date.now()))
  location.href = wpAdminUrl(document, location.href, PAGE).href
}

export function resumeWpBlockUpdates(): void {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  if (Date.now() - Number(raw) < MAX_AGE_MS && isEumPluginsPage()) block()
}
