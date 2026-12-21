import { showChoice } from './choice'
import { showPrompt } from './prompt'
import { showErrorToast, showToast } from './toast'
import { wpAdminUrl } from './wpphp'
import { AIOWM_NAME, checkAiowmVersion } from './wpaiowm'

// `wamdb`: All-in-One WP Migration backups page → how many → delete that many backups from the
// bottom of the list up (the list is newest first, so the oldest go first; the newest one is always
// kept). Same as go-wp's chooseBackupsToDelete, but instead of clicking ⋯ → Delete (its confirm()
// can't be accepted from a content script) it sends the request that menu item sends.
const STORAGE_KEY = 'bs-wp-backup-delete'
const MAX_AGE_MS = 30_000
const WAIT_MS = 8_000

type Pending = { step: 'start'; at: number } | { step: 'done'; at: number; message: string; error: boolean }

type Backup = { name: string; date: string; size: string }

function isBackupsPage(): boolean {
  return /\/wp-admin\/admin\.php$/.test(location.pathname)
    && new URLSearchParams(location.search).get('page') === 'ai1wm_backups'
}

function save(p: Pending): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(p))
}

function cellText(row: Element, cls: string): string {
  return row.querySelector(`.${cls}`)?.textContent?.trim().replace(/\s+/g, ' ') ?? ''
}

// Rows top to bottom (newest first).
function listBackups(): Backup[] {
  return Array.from(document.querySelectorAll('table.ai1wm-backups tbody tr'))
    .map(row => ({
      name: cellText(row, 'ai1wm-backup-filename'),
      date: cellText(row, 'ai1wm-column-date'),
      size: cellText(row, 'ai1wm-column-size'),
    }))
    .filter(b => b.name.endsWith('.wpress'))
}

// wp_localize_script output (`var ai1wm_backups = {..."secret_key":"..."}`); its <script> id and
// layout vary (own `ai1wm_backups-js-extra` tag, or several objects in one tag), so search every
// inline script. The key is the same in all ai1wm objects (import / export / backups).
async function ajaxConfig(): Promise<{ url: string; secretKey: string } | null> {
  let secretKey = ''
  for (const script of Array.from(document.querySelectorAll('script:not([src])'))) {
    const text = script.textContent ?? ''
    if (!text.includes('secret_key')) continue
    const m = text.match(/var\s+ai1wm_backups\s*=[\s\S]*?"secret_key"\s*:\s*"([^"]+)"/)
      ?? text.match(/var\s+ai1wm_\w+\s*=[\s\S]*?"secret_key"\s*:\s*"([^"]+)"/)
    if (m) { secretKey = m[1]; if (text.includes('ai1wm_backups')) break }
  }
  // Fallback: the variable itself, read in the page's world by the background
  if (!secretKey) secretKey = await chrome.runtime.sendMessage({ type: 'aiowmSecretKey' }).catch(() => null) ?? ''
  if (!secretKey) return null
  return { url: wpAdminUrl(document, location.href, 'admin-ajax.php?action=ai1wm_backups').href, secretKey }
}

async function deleteBackup(url: string, secretKey: string, archive: string): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    body: new URLSearchParams({ secret_key: secretKey, archive }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const text = await res.text()
  let data: { errors?: string[] }
  try { data = JSON.parse(text) as { errors?: string[] } } catch { throw new Error('bad response (secret key?)') }
  if (data.errors?.length) throw new Error(data.errors.join('; '))
}

async function runDelete(victims: Backup[]): Promise<void> {
  const config = await ajaxConfig()
  if (!config) { showErrorToast('secret key not found on the backups page', `${AIOWM_NAME}: `); return }
  let deleted = 0
  for (const b of victims) {
    showToast(`${deleted + 1}/${victims.length} ${b.name}`, 'Deleting ')
    try {
      await deleteBackup(config.url, config.secretKey, b.name)
      deleted++
    } catch (e) {
      save({ step: 'done', at: Date.now(), error: true, message: `deleted ${deleted}/${victims.length}, failed on ${b.name}: ${(e as Error).message}` })
      location.reload()
      return
    }
  }
  save({ step: 'done', at: Date.now(), error: false, message: `${deleted} backup(s) deleted` })
  location.reload()
}

function askCount(): void {
  const backups = listBackups()
  if (backups.length < 2) { showToast(`${backups.length} backup — nothing to delete (the newest is kept)`, `${AIOWM_NAME}: `); return }
  const max = backups.length - 1
  // Bottom first, so typing N marks rows 1..N = the ones to delete.
  const bottomUp = [...backups].reverse()
  showPrompt(`Delete how many backups from the bottom? (1-${max}, the newest is kept)`, '1', (value) => {
    const count = Number(value)
    if (!Number.isInteger(count) || count < 1 || count > max) {
      showErrorToast(`"${value}" — enter a number 1-${max}`, `${AIOWM_NAME}: `)
      return
    }
    const victims = bottomUp.slice(0, count)
    showChoice(
      `Delete ${count} backup(s)?\n${victims.map(b => `${b.name} · ${b.date} · ${b.size}`).join('\n')}`,
      [
        { key: 'y', label: 'Delete', run: () => void runDelete(victims) },
        { key: 'n', label: 'Cancel', run: () => {} },
      ],
    )
  }, bottomUp.map(b => `${b.name} · ${b.date} · ${b.size}`), true)
}

function waitForBackups(): void {
  const until = Date.now() + WAIT_MS
  const tick = (): void => {
    if (listBackups().length > 0) { askCount(); return }
    if (Date.now() > until) { showErrorToast('no backups found', `${AIOWM_NAME}: `); return }
    setTimeout(tick, 200)
  }
  tick()
}

export async function deleteOldWpBackups(): Promise<boolean> {
  if (!await checkAiowmVersion()) return false
  if (isBackupsPage()) { waitForBackups(); return true }
  save({ step: 'start', at: Date.now() })
  location.href = wpAdminUrl(document, location.href, 'admin.php?page=ai1wm_backups').href
  return true
}

export function resumeWpBackupDelete(): void {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  let p: Pending
  try { p = JSON.parse(raw) as Pending } catch { return }
  if (Date.now() - p.at > MAX_AGE_MS || !isBackupsPage()) return
  if (p.step === 'start') waitForBackups()
  else if (p.error) showErrorToast(p.message, `${AIOWM_NAME}: `)
  else showToast(p.message, `${AIOWM_NAME}: `)
}
