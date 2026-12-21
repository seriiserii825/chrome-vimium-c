import { showErrorToast, showToast } from './toast'
import { writeText } from './clipboard'
import { wpAdminUrl } from './wpphp'
import { AIOWM_NAME, checkAiowmVersion } from './wpaiowm'

// `wamcdl`: All-in-One WP Migration backups page → hints on the backup file names →
// copy the picked backup's download URL.
const STORAGE_KEY = 'bs-wp-backup-link'
const MAX_AGE_MS = 30_000
// The list can be filled after load (ai1wm refreshes it via ajax): wait for it this long.
const WAIT_MS = 8_000

function isBackupsPage(): boolean {
  return /\/wp-admin\/admin\.php$/.test(location.pathname)
    && new URLSearchParams(location.search).get('page') === 'ai1wm_backups'
}

export function getBackupNames(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.ai1wm-backup-filename'))
    .filter(el => el.textContent?.trim() && el.getClientRects().length > 0)
}

// The "Scarica" link of the row; without it (download disabled) the default backups folder.
export function backupDownloadUrl(name: HTMLElement): string {
  const row = name.closest('tr')
  const link = row?.querySelector<HTMLAnchorElement>('a[download][href]')
  if (link) return link.href
  const file = name.textContent?.trim() ?? ''
  const admin = wpAdminUrl(document, location.href, '')
  const root = admin.href.replace(/wp-admin\/$/, '')
  return `${root}wp-content/ai1wm-backups/${encodeURIComponent(file)}`
}

export function copyBackupLinkDone(url: string): void {
  showToast(url, 'Backup link copied: ')
}

function waitForBackups(start: () => void): void {
  const until = Date.now() + WAIT_MS
  const tick = (): void => {
    if (getBackupNames().length > 0) { start(); return }
    if (Date.now() > until) { showErrorToast('no backups found', `${AIOWM_NAME}: `); return }
    setTimeout(tick, 200)
  }
  tick()
}

// `start` begins the hint session (content.ts owns it).
export async function copyWpBackupLink(start: () => void): Promise<boolean> {
  if (!await checkAiowmVersion()) return false
  if (isBackupsPage()) { waitForBackups(start); return true }
  goToBackups('hints')
  return true
}

// After `wab` → m: backups page, copy the newest backup's link (top row), no hints.
function copyLatest(): void {
  const first = getBackupNames()[0]
  const url = backupDownloadUrl(first)
  void writeText(url).then(() => copyBackupLinkDone(url))
}

export function copyLatestWpBackupLink(): void {
  if (isBackupsPage()) { waitForBackups(copyLatest); return }
  goToBackups('latest')
}

type Mode = 'hints' | 'latest'

function goToBackups(mode: Mode): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ mode, at: Date.now() }))
  location.href = wpAdminUrl(document, location.href, 'admin.php?page=ai1wm_backups').href
}

export function resumeWpBackupLink(start: () => void): void {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return
  sessionStorage.removeItem(STORAGE_KEY)
  let data: { mode: Mode, at: number }
  try { data = JSON.parse(raw) as { mode: Mode, at: number } } catch { return }
  if (Date.now() - data.at > MAX_AGE_MS || !isBackupsPage()) return
  waitForBackups(data.mode === 'latest' ? copyLatest : start)
}
