import { showErrorToast, showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// Contact Form 7 → "Validate configuration": open the validate page and press
// its submit ("Valida ora N moduli di contatto").
const PAGE = 'admin.php?page=wpcf7&action=validate'
// Survives the navigation to the validate page.
const STORAGE_KEY = 'bs-wp-validate-forms'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
const WAIT_MS = 5_000

function isValidatePage(): boolean {
  const p = new URLSearchParams(location.search)
  return /\/wp-admin\/admin\.php$/.test(location.pathname)
    && p.get('page') === 'wpcf7' && p.get('action') === 'validate'
}

function findSubmit(): HTMLInputElement | HTMLButtonElement | null {
  const action = document.querySelector<HTMLInputElement>('form input[type="hidden"][name="action"][value="validate"]')
  return action?.form?.querySelector<HTMLInputElement | HTMLButtonElement>(
    'input[type="submit"], button[type="submit"]',
  ) ?? null
}

function validate(): void {
  const started = Date.now()
  const tick = () => {
    const submit = findSubmit()
    if (!submit) {
      if (Date.now() - started < WAIT_MS) { setTimeout(tick, 200); return }
      showErrorToast('CF7 validate button not found', '')
      return
    }
    submit.scrollIntoView({ block: 'center' })
    showToast(`CF7: ${submit instanceof HTMLInputElement ? submit.value : submit.textContent?.trim() ?? 'validating'}…`, '')
    submit.click()
  }
  tick()
}

export function validateWpForms(): void {
  if (isValidatePage()) { validate(); return }
  sessionStorage.setItem(STORAGE_KEY, String(Date.now()))
  location.href = wpAdminUrl(document, location.href, PAGE).href
}

export function resumeWpValidateForms(): void {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  if (Date.now() - Number(raw) < MAX_AGE_MS && isValidatePage()) validate()
}
