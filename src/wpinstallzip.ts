import { showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// `wai`: upload a plugin zip from disk (read by the native host native/plugin_zip.py,
// since a content script can't read local files), then activate it.
const ZIP_PATH = '~/Documents/plugins-wp/set-atf-email-mu-plugin.zip'

// Survives: plugin-install.php → (upload) update.php → (replace existing?) → plugins.php.
const KEY = 'bs-wp-install-zip'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 120_000

// upload: on plugin-install.php, put the zip in the form and submit it.
// activate: on update.php (upload result), replace the existing copy or activate.
// done: activation landed on plugins.php, report the result.
type Step = 'upload' | 'activate' | 'done'

function save(step: Step): void {
  sessionStorage.setItem(KEY, JSON.stringify({ step, at: Date.now() }))
}

function take(): Step | null {
  const raw = sessionStorage.getItem(KEY)
  if (!raw) return null
  sessionStorage.removeItem(KEY)
  try {
    const data = JSON.parse(raw) as { step: Step; at: number }
    return Date.now() - data.at < MAX_AGE_MS ? data.step : null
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

function readChunk(offset: number): Promise<Chunk> {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: 'pluginZipNative', payload: { action: 'read', path: ZIP_PATH, offset } }, (reply?: Chunk) => {
      if (chrome.runtime.lastError || !reply) resolve({ ok: false, error: chrome.runtime.lastError?.message ?? 'no reply' })
      else resolve(reply)
    })
  })
}

async function readZip(): Promise<File> {
  const parts: Uint8Array<ArrayBuffer>[] = []
  let offset = 0
  let name = 'plugin.zip'
  for (;;) {
    const chunk = await readChunk(offset)
    if (!chunk.ok || chunk.data === undefined || chunk.size === undefined) throw new Error(chunk.error ?? 'read failed')
    name = chunk.name ?? name
    const bytes = Uint8Array.from(atob(chunk.data), c => c.charCodeAt(0))
    parts.push(bytes)
    offset += bytes.length
    if (offset >= chunk.size || bytes.length === 0) break
  }
  return new File(parts, name, { type: 'application/zip' })
}

async function uploadStep(input: HTMLInputElement): Promise<void> {
  let file: File
  try {
    file = await readZip()
  } catch (e) {
    showToast(`Plugin zip: ${(e as Error).message}`, '')
    return
  }
  const transfer = new DataTransfer()
  transfer.items.add(file)
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  const form = input.form
  if (!form) { showToast('Upload form not found', ''); return }
  save('activate')
  showToast(`Uploading ${file.name}…`, '')
  form.submit()
}

// Upload result page: WordPress either offers "Replace current with uploaded" (the
// plugin is already installed) or an "Activate Plugin" link.
function activateStep(): void {
  const replace = document.querySelector<HTMLElement>('a.update-from-upload-overwrite')
  if (replace) {
    save('activate')
    showToast('Replacing installed plugin…', '')
    replace.click()
    return
  }
  const activate = document.querySelector<HTMLAnchorElement>('.wrap a[href*="action=activate"]')
  if (!activate) { showToast('Plugin uploaded, but no Activate link found', ''); return }
  save('done')
  showToast('Activating plugin…', '')
  activate.click()
}

export function installWpZipPlugin(): void {
  const input = zipInput()
  if (isPage('plugin-install.php') && input) { void uploadStep(input); return }
  save('upload')
  location.href = wpAdminUrl(document, location.href, 'plugin-install.php?tab=upload').href
}

export function resumeWpZipPlugin(): void {
  const step = take()
  if (!step) return
  // Any other page (e.g. bounced to wp-login.php) drops the request.
  if (step === 'upload' && isPage('plugin-install.php')) {
    const input = zipInput()
    if (input) void uploadStep(input)
    else showToast('Upload form not found', '')
  } else if (step === 'activate' && isPage('update.php')) {
    activateStep()
  } else if (step === 'done' && isPage('plugins.php')) {
    const notice = document.querySelector<HTMLElement>('#message, .notice')
    showToast(notice?.innerText.trim() || 'Plugin activated', '')
  }
}
