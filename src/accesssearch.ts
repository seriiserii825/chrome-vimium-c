import { readText } from './clipboard'
import { showChoice } from './choice'
import { showToast } from './toast'

const PROJECTS_URL = 'https://access.bludelego.it/project'
const INPUT_ID = 'search-project-url-input'
// chrome.storage, not sessionStorage: the request has to cross origins.
const STORAGE_KEY = 'bsAccessSearch'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000
// The input may be rendered by the page's JS after load.
const WAIT_MS = 10_000

type Request = { at: number; term: string }

function isProjectsPage(): boolean {
  return location.origin + location.pathname.replace(/\/$/, '') === PROJECTS_URL
}

// Hostname of a URL-ish string ("https://a.com/x", "a.com/x"), or null.
function domainOf(text: string): string | null {
  const value = text.trim()
  if (!value || /\s/.test(value)) return null
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`
  try {
    const url = new URL(candidate)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.hostname !== 'localhost' && !url.hostname.includes('.')) return null
    return url.hostname
  } catch {
    return null
  }
}

// Type the term into the search input like a user would, leaving the cursor at the end.
function fillSearch(input: HTMLInputElement, term: string): void {
  input.focus()
  // Native setter so framework-controlled inputs (React/Vue) notice the change.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (setter) setter.call(input, term); else input.value = term
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  try { input.setSelectionRange(term.length, term.length) } catch { /* unsupported input type */ }
}

function searchFor(term: string): void {
  const deadline = Date.now() + WAIT_MS
  const tryFill = (): void => {
    const input = document.getElementById(INPUT_ID) as HTMLInputElement | null
    if (input) { fillSearch(input, term); return }
    if (Date.now() < deadline) setTimeout(tryFill, 100)
  }
  tryFill()
}

function go(term: string): void {
  if (isProjectsPage()) { searchFor(term); return }
  const req: Request = { at: Date.now(), term }
  void chrome.storage.local.set({ [STORAGE_KEY]: req }).then(() => {
    void chrome.runtime.sendMessage({ type: 'navigateTo', url: PROJECTS_URL })
  })
}

export async function findInAccess(): Promise<void> {
  let clip: string | null = null
  try { clip = domainOf(await readText()) } catch { /* no clipboard access */ }
  // On the access page itself its own host is useless as a search term.
  const page = isProjectsPage() ? null : domainOf(location.href)

  if (clip && page && clip !== page) {
    showChoice('Search access for:', [
      { key: 'c', label: `clipboard: ${clip}`, run: () => go(clip) },
      { key: 'p', label: `page: ${page}`, run: () => go(page) },
    ])
    return
  }
  const term = clip ?? page
  if (!term) { showToast('No domain in clipboard or page', ''); return }
  go(term)
}

export function resumeAccessSearch(): void {
  if (!isProjectsPage()) return
  chrome.storage.local.get(STORAGE_KEY, (res) => {
    const req = res[STORAGE_KEY] as Request | number | undefined
    if (!req) return
    void chrome.storage.local.remove(STORAGE_KEY)
    if (typeof req !== 'object' || !req.term) return
    if (Date.now() - req.at < MAX_AGE_MS) searchFor(req.term)
  })
}
