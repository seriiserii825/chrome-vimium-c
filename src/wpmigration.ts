import { showChoice } from './choice'
import { showErrorToast, showToast } from './toast'
import { markUpdateStep } from './updatesites'
import { wpAdminUrl } from './wpphp'
import { AIOWM_NAME as PLUGIN_NAME, AIOWM_PLUGIN as PLUGIN, checkAiowmVersion } from './wpaiowm'
// Survives the navigation to plugins.php and the reload after (de)activation.
const STORAGE_KEY = 'bs-wp-migration'
// A stale request (e.g. bounced through the login page) must not fire later.
const MAX_AGE_MS = 30_000

type Pending = { step: 'ask' } | { step: 'done', message: string }

function save(pending: Pending): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...pending, at: Date.now() }))
}

function take(): Pending | null {
  const raw = sessionStorage.getItem(STORAGE_KEY)
  if (!raw) return null
  sessionStorage.removeItem(STORAGE_KEY)
  try {
    const data = JSON.parse(raw) as Pending & { at: number }
    return Date.now() - data.at < MAX_AGE_MS ? data : null
  } catch {
    return null
  }
}

function isPluginsPage(): boolean {
  return /\/wp-admin\/plugins\.php$/.test(location.pathname)
}

// Shows the current state and asks before (de)activating.
function askToggle(): void {
  const deactivate = document.getElementById(`deactivate-${PLUGIN}`)
  const activate = document.getElementById(`activate-${PLUGIN}`)
  const link = deactivate ?? activate
  if (!link) { showErrorToast(`${PLUGIN_NAME} not installed`, ''); return }
  const verb = deactivate ? 'Deactivate' : 'Activate'
  showChoice(`${PLUGIN_NAME} is ${deactivate ? 'ACTIVE' : 'INACTIVE'}. ${verb}?`, [
    { key: 'y', label: verb, run: () => {
      save({ step: 'done', message: `${PLUGIN_NAME} ${deactivate ? 'deactivated' : 'activated'}` })
      link.click()
    } },
    { key: 'n', label: 'Cancel', run: () => {} },
  ], () => { if (deactivate) markUpdateStep('toggleWpMigration', false) })
}

// false = the version check failed, nothing was started.
export async function toggleWpMigration(): Promise<boolean> {
  if (!await checkAiowmVersion()) return false
  if (isPluginsPage()) { askToggle(); return true }
  save({ step: 'ask' })
  location.href = wpAdminUrl(document, location.href, 'plugins.php').href
  return true
}

export function resumeWpMigration(): void {
  const pending = take()
  if (!pending) return
  if (pending.step === 'done') showToast(pending.message, '')
  else if (isPluginsPage()) askToggle()
}
