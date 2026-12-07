import { showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// profile.php is always the logged-in user's own profile.
// Unchecks "Show Toolbar when viewing site" and saves the profile, then
// returns to the page the action was started from.
const STORAGE_KEY = 'bs-wp-user-bar'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000

// open:   navigating to profile.php, uncheck + save there
// saving: profile form submitted, go back once the save page loads
// done:   back on the original page, show the result toast
interface Pending {
  phase: 'open' | 'saving' | 'done'
  at: number
  back?: string
  msg?: string
}

function save(p: Omit<Pending, 'at'>): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...p, at: Date.now() }))
}

function isProfilePage(): boolean {
  return /\/wp-admin\/profile\.php$/.test(location.pathname)
}

function goBack(back: string, msg: string): void {
  save({ phase: 'done', msg })
  location.href = back
}

function disable(back?: string): void {
  const box = document.querySelector<HTMLInputElement>('#admin_bar_front')
  if (!box) { showToast('Toolbar checkbox not found', ''); return }
  box.scrollIntoView({ block: 'center' })
  if (!box.checked) {
    if (back) goBack(back, 'Toolbar already disabled')
    else showToast('Toolbar already disabled', '')
    return
  }
  box.checked = false
  box.dispatchEvent(new Event('change', { bubbles: true }))
  const submit = box.form?.querySelector<HTMLElement>('#submit, [type="submit"]')
  if (!submit) { showToast('Toolbar unchecked — save button not found', ''); return }
  showToast('Toolbar disabled, saving profile…', '')
  if (back) save({ phase: 'saving', back })
  submit.click()
}

export function disableWpUserBar(): void {
  if (isProfilePage()) { disable(); return }
  save({ phase: 'open', back: location.href })
  location.href = wpAdminUrl(document, location.href, 'profile.php').href
}

export function resumeWpUserBar(): void {
  if (window !== window.top) return
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  let p: Pending
  try { p = JSON.parse(raw) as Pending } catch { return }
  if (typeof p !== 'object' || !p || Date.now() - p.at > MAX_AGE_MS) return

  if (p.phase === 'done') { if (p.msg) showToast(p.msg, ''); return }
  if (!isProfilePage()) return
  if (p.phase === 'open') { disable(p.back); return }
  if (p.phase === 'saving' && p.back) {
    // Save failed (validation error etc.): stay on the profile page.
    if (document.querySelector('#profile-page .notice-error, #profile-page .error, .notice-error, #message.error')) {
      showToast('Profile not saved — staying here', '')
      return
    }
    goBack(p.back, 'Toolbar disabled')
  }
}
