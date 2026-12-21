import { showErrorToast, showToast } from './toast'
import { wpAdminUrl } from './wpphp'
import { WP_SECURITY_PHP, checkWpSecurityInstalled } from './wpsecurity'
import { AIOWM_VERSION, AIOWM_ZIP, checkAiowmVersion } from './wpaiowm'

// `wai` / `wami` / `wsi`: upload a plugin zip from disk (read by the native host native/plugin_zip.py,
// since a content script can't read local files), then activate it.
export const ATF_EMAIL_ZIP = '~/Documents/plugins-wp/set-atf-email-mu-plugin.zip'
export { AIOWM_ZIP }

// Survives: plugin-install.php → (upload) update.php → (replace existing?) → plugins.php.
const KEY = 'bs-wp-install-zip'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 120_000

// upload: on plugin-install.php, put the zip in the form and submit it.
// activate: on update.php (upload result), replace the existing copy or activate.
// done: activation landed on plugins.php, report the result.
type Step = 'upload' | 'activate' | 'done'

type Saved = { step: Step; path: string; at: number }

function save(step: Step, path: string): void {
  sessionStorage.setItem(KEY, JSON.stringify({ step, path, at: Date.now() }))
}

function take(): Saved | null {
  const raw = sessionStorage.getItem(KEY)
  if (!raw) return null
  sessionStorage.removeItem(KEY)
  try {
    const data = JSON.parse(raw) as Saved
    return Date.now() - data.at < MAX_AGE_MS ? { ...data, path: data.path ?? ATF_EMAIL_ZIP } : null
  } catch {
    return null
  }
}

function isPage(page: string): boolean {
  return location.pathname.endsWith(`/wp-admin/${page}`)
}

function zipInput(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('.wp-upload-form #pluginzip')
}

type Chunk = { ok: boolean; noHost?: boolean; error?: string; name?: string; size?: number; data?: string }

function readChunk(path: string, offset: number): Promise<Chunk> {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: 'pluginZipNative', payload: { action: 'read', path, offset } }, (reply?: Chunk) => {
      if (chrome.runtime.lastError || !reply) resolve({ ok: false, error: chrome.runtime.lastError?.message ?? 'no reply' })
      else resolve(reply)
    })
  })
}

async function readZip(path: string): Promise<File> {
  const parts: Uint8Array<ArrayBuffer>[] = []
  let offset = 0
  let name = 'plugin.zip'
  for (;;) {
    const chunk = await readChunk(path, offset)
    if (!chunk.ok || chunk.data === undefined || chunk.size === undefined) throw new Error(chunk.error ?? 'read failed')
    name = chunk.name ?? name
    const bytes = Uint8Array.from(atob(chunk.data), c => c.charCodeAt(0))
    parts.push(bytes)
    offset += bytes.length
    if (offset >= chunk.size || bytes.length === 0) break
  }
  return new File(parts, name, { type: 'application/zip' })
}

async function uploadStep(input: HTMLInputElement, path: string): Promise<void> {
  let file: File
  try {
    file = await readZip(path)
  } catch (e) {
    showErrorToast(`Plugin zip: ${(e as Error).message}`, '')
    return
  }
  const transfer = new DataTransfer()
  transfer.items.add(file)
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  const form = input.form
  if (!form) { showErrorToast('Upload form not found', ''); return }
  save('activate', path)
  showToast(`Uploading ${file.name}…`, '')
  form.submit()
}

// Upload result page: WordPress either offers "Replace current with uploaded" (the
// plugin is already installed) or an "Activate Plugin" link.
function activateStep(path: string): void {
  const replace = document.querySelector<HTMLElement>('a.update-from-upload-overwrite')
  if (replace) {
    save('activate', path)
    showToast('Replacing installed plugin…', '')
    replace.click()
    return
  }
  const activate = document.querySelector<HTMLAnchorElement>('.wrap a[href*="action=activate"]')
  if (!activate) { showErrorToast('Plugin uploaded, but no Activate link found', ''); return }
  save('done', path)
  showToast('Activating plugin…', '')
  activate.click()
}

export function installWpZipPlugin(path: string): void {
  const input = zipInput()
  if (isPage('plugin-install.php') && input) { void uploadStep(input, path); return }
  save('upload', path)
  location.href = wpAdminUrl(document, location.href, 'plugin-install.php?tab=upload').href
}

export function resumeWpZipPlugin(): void {
  const saved = take()
  if (!saved) return
  const { step, path } = saved
  // Any other page (e.g. bounced to wp-login.php) drops the request.
  if (step === 'upload' && isPage('plugin-install.php')) {
    const input = zipInput()
    if (input) void uploadStep(input, path)
    else showErrorToast('Upload form not found', '')
  } else if (step === 'activate' && isPage('update.php')) {
    activateStep(path)
  } else if (step === 'done' && isPage('plugins.php')) {
    const notice = document.querySelector<HTMLElement>('#message, .notice')
    const message = notice?.innerText.trim() || 'Plugin activated'
    // The uploaded zip must have installed exactly the expected version (error toast otherwise).
    if (path === AIOWM_ZIP) void checkAiowmVersion().then(ok => { if (ok) showToast(`${message} (v${AIOWM_VERSION})`, '') })
    else if (path === WP_SECURITY_PHP) void checkWpSecurityInstalled()
    else showToast(message, '')
  }
}
