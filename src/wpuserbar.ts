import { showErrorPopup, showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// profile.php is always the logged-in user's own profile.
// Unchecks "Show Toolbar when viewing site" and saves the profile, then
// returns to the page the action was started from.
const STORAGE_KEY = 'bs-wp-user-bar'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 60_000
// Submit normally navigates within this time; if not, something blocked it.
const SUBMIT_WATCHDOG_MS = 6_000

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

function fail(title: string, details: string[] = []): void {
  sessionStorage.removeItem(STORAGE_KEY)
  showErrorPopup(`wubd: ${title}`, details)
}

function fieldName(el: Element): string {
  const label = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent?.trim()
  return label || el.getAttribute('name') || el.tagName.toLowerCase()
}

function disable(back?: string): void {
  try {
    disableUnsafe(back)
  } catch (e) {
    fail('unexpected error', [String(e instanceof Error ? e.stack ?? e.message : e)])
  }
}

function disableUnsafe(back?: string): void {
  const box = document.querySelector<HTMLInputElement>('#admin_bar_front')
  if (!box) { fail('toolbar checkbox #admin_bar_front not found on the profile page'); return }
  box.scrollIntoView({ block: 'center' })
  if (!box.checked) {
    if (back) goBack(back, 'Toolbar already disabled')
    else showToast('Toolbar already disabled', '')
    return
  }
  box.checked = false
  box.dispatchEvent(new Event('change', { bubbles: true }))
  const form = box.form
  // Prefer WP's own "Update profile" button: plugins may add other submit
  // buttons earlier in the form.
  const submit = form?.querySelector<HTMLButtonElement | HTMLInputElement>('#submit')
    ?? form?.querySelector<HTMLButtonElement | HTMLInputElement>('[type="submit"]')
  if (!form) { fail('checkbox is not inside a form — toolbar unchecked but not saved'); return }
  if (!submit) { fail('"Update profile" button not found — toolbar unchecked but not saved'); return }

  // A required field left empty (e.g. ACF user fields) silently blocks submit.
  const invalid = Array.from(form.querySelectorAll<HTMLElement>(':invalid:not(form):not(fieldset)'))
  if (invalid.length) {
    invalid[0].scrollIntoView({ block: 'center' })
    form.reportValidity()
    fail('profile not saved — invalid fields (toolbar unchecked, fix and click "Update profile")',
      invalid.map(el => `${fieldName(el)}: ${(el as HTMLInputElement).validationMessage || 'invalid'}`))
    return
  }

  showToast('Toolbar disabled, saving profile…', '')
  if (back) save({ phase: 'saving', back })

  let leaving = false
  const pageErrors: string[] = []
  const onError = (e: ErrorEvent): void => { pageErrors.push(e.message || String(e.error)) }
  window.addEventListener('error', onError)
  window.addEventListener('pagehide', () => { leaving = true }, { once: true })
  window.addEventListener('beforeunload', () => { leaving = true }, { once: true })
  // Runs after page handlers (window, bubble): did a plugin cancel the submit?
  let cancelled = false
  const onSubmit = (e: Event): void => {
    if (e.target === form) setTimeout(() => { cancelled = e.defaultPrevented }, 0)
  }
  window.addEventListener('submit', onSubmit)

  try {
    form.requestSubmit(submit)
  } catch (e) {
    window.removeEventListener('error', onError)
    window.removeEventListener('submit', onSubmit)
    fail('submit threw an error', [String(e instanceof Error ? e.message : e)])
    return
  }

  setTimeout(() => {
    window.removeEventListener('error', onError)
    window.removeEventListener('submit', onSubmit)
    if (leaving) return
    const details = [
      cancelled ? 'submit was cancelled by a page script (plugin)' : 'the form did not navigate',
      ...pageErrors.map(m => `JS error: ${m}`),
      'toolbar is unchecked — click "Update profile" manually',
    ]
    fail('profile save did not start', details)
  }, SUBMIT_WATCHDOG_MS)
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
  if (typeof p !== 'object' || !p) return
  if (Date.now() - p.at > MAX_AGE_MS) {
    if (p.phase !== 'done') fail(`timed out (> ${MAX_AGE_MS / 1000}s) at step "${p.phase}"`, ['page load or save took too long — check the toolbar setting manually'])
    return
  }

  if (p.phase === 'done') { if (p.msg) showToast(p.msg, ''); return }
  if (!isProfilePage()) {
    fail(`expected profile.php, landed on ${location.pathname}`, ['maybe logged out or redirected — toolbar not changed'])
    return
  }
  if (p.phase === 'open') { disable(p.back); return }
  if (p.phase === 'saving' && p.back) {
    // WP redirects to profile.php?updated=1 after a successful save; on
    // errors it re-renders the form without redirecting. Don't look for
    // generic .notice-error: plugin notices show on every admin page.
    if (!new URLSearchParams(location.search).has('updated')) {
      const errs = Array.from(document.querySelectorAll('#profile-page > .error, #profile-page > .notice-error'))
      const details = errs.flatMap(el => {
        const items = Array.from(el.querySelectorAll('li, p'), x => x.textContent?.trim() ?? '').filter(Boolean)
        return items.length ? items : [el.textContent?.trim() ?? '']
      }).filter(Boolean)
      errs[0]?.scrollIntoView({ block: 'center' })
      fail('profile not saved — WordPress returned errors', details.length ? details : ['no ?updated=1 after save, no error message found'])
      return
    }
    goBack(p.back, 'Toolbar disabled')
  }
}
