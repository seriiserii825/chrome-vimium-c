import { showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// profile.php is always the logged-in user's own profile.
// Unchecks "Show Toolbar when viewing site" and saves the profile.
const STORAGE_KEY = 'bs-wp-user-bar'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000

function isProfilePage(): boolean {
  return /\/wp-admin\/profile\.php$/.test(location.pathname)
}

function disable(): void {
  const box = document.querySelector<HTMLInputElement>('#admin_bar_front')
  if (!box) { showToast('Toolbar checkbox not found', ''); return }
  box.scrollIntoView({ block: 'center' })
  if (!box.checked) { showToast('Toolbar already disabled', ''); return }
  box.checked = false
  box.dispatchEvent(new Event('change', { bubbles: true }))
  const submit = box.form?.querySelector<HTMLElement>('#submit, [type="submit"]')
  if (!submit) { showToast('Toolbar unchecked — save button not found', ''); return }
  showToast('Toolbar disabled, saving profile…', '')
  submit.click()
}

export function disableWpUserBar(): void {
  if (isProfilePage()) { disable(); return }
  sessionStorage.setItem(STORAGE_KEY, String(Date.now()))
  location.href = wpAdminUrl(document, location.href, 'profile.php').href
}

export function resumeWpUserBar(): void {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  if (Date.now() - Number(raw) < MAX_AGE_MS && isProfilePage()) disable()
}
