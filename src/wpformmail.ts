import { showErrorToast, showToast } from './toast'
import { showPrompt } from './prompt'
import { writeText } from './clipboard'
import { wpAdminUrl } from './wpphp'

// Contact Form 7: forms list → ask form index → edit page → Mail tab →
// copy the current recipient, replace it with mine, then save.
const LIST_PAGE = 'admin.php?page=wpcf7'
const MY_EMAIL = 'seriiburduja@gmail.com'
// Survives the navigations; { step, time }.
const STORAGE_KEY = 'bs-wp-form-mail'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
const WAIT_MS = 5_000

type Step = 'list' | 'edit'

function isCf7Page(): boolean {
  return /\/wp-admin\/admin\.php$/.test(location.pathname)
    && new URLSearchParams(location.search).get('page') === 'wpcf7'
}

function isEditPage(): boolean {
  const p = new URLSearchParams(location.search)
  return isCf7Page() && p.get('action') === 'edit' && !!p.get('post')
}

function isListPage(): boolean {
  return isCf7Page() && !new URLSearchParams(location.search).get('action')
}

function save(step: Step): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ step, time: Date.now() }))
}

function waitFor<T>(find: () => T | null, onFound: (el: T) => void, onMissing: () => void): void {
  const started = Date.now()
  const tick = () => {
    const el = find()
    if (el) { onFound(el); return }
    if (Date.now() - started < WAIT_MS) { setTimeout(tick, 200); return }
    onMissing()
  }
  tick()
}

function askIndex(): void {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('#the-list a.row-title'))
  if (!links.length) { showToast('No Contact Form 7 forms', ''); return }
  const names = links.map((a) => {
    const id = new URL(a.href).searchParams.get('post')
    return `${a.textContent?.trim() || '(no title)'}${id ? `  (id ${id})` : ''}`
  })
  showPrompt(`Form index (1–${links.length})`, '1', (value) => {
    const index = Number(value)
    const link = Number.isInteger(index) ? links[index - 1] : undefined
    if (!link) { showErrorToast(`No form #${value}`, ''); return }
    save('edit')
    location.href = link.href
  }, names)
}

function replaceRecipient(): void {
  waitFor(
    () => document.querySelector<HTMLButtonElement>('#mail-panel-tab'),
    (tab) => {
      // The field exists in the hidden panel from the start, but CF7 binds its
      // tab handlers in its own script, which may not have run yet — so a single
      // early click can be lost. Re-click until the field is actually visible.
      waitFor(
        () => {
          const input = document.querySelector<HTMLInputElement>('#wpcf7-mail-recipient')
          if (input && input.getClientRects().length) return input
          tab.click()
          return null
        },
        (input) => { void swap(input) },
        () => showErrorToast('CF7 Mail tab did not open (recipient field hidden or missing)', ''),
      )
    },
    () => showErrorToast('CF7 Mail tab not found', ''),
  )
}

async function swap(input: HTMLInputElement): Promise<void> {
  const old = input.value
  let copied = true
  try { await writeText(old) } catch { copied = false }
  input.value = MY_EMAIL
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  input.scrollIntoView({ block: 'center' })
  const submit = input.form?.querySelector<HTMLButtonElement>('button[type="submit"][name="wpcf7-save"]')
    ?? document.querySelector<HTMLButtonElement>('button[type="submit"][name="wpcf7-save"]')
  showToast(`${copied ? 'Copied' : 'Could not copy'}: ${old} → recipient set to ${MY_EMAIL}${submit ? ', saving…' : ' (save button not found)'}`, '', !copied || !submit)
  submit?.click()
}

export function editWpFormMail(): void {
  if (isEditPage()) { replaceRecipient(); return }
  if (isListPage()) { askIndex(); return }
  save('list')
  location.href = wpAdminUrl(document, location.href, LIST_PAGE).href
}

export function resumeWpFormMail(): void {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  let state: { step?: Step; time?: number }
  try { state = JSON.parse(raw) } catch { return }
  if (Date.now() - (state.time ?? 0) > MAX_AGE_MS) return
  if (state.step === 'list' && isListPage()) askIndex()
  else if (state.step === 'edit' && isEditPage()) replaceRecipient()
}
