import { showChoice } from './choice'
import { showErrorToast, showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// `wsi`: put wp-security.php into wp-content/mu-plugins. The native host wraps the .php in an
// installer plugin zip, the rest is the `wai` flow (wpinstallzip.ts).
export const WP_SECURITY_PHP = '~/Documents/plugins-wp/wp-security.php'
const FILE = 'wp-security.php'
const SLUG = 'wp-security-hardening'
const SELECTOR = `tr[data-plugin="${FILE}"], tr[data-slug="${SLUG}"]`

async function pluginRows(status: string): Promise<HTMLElement[]> {
  const url = wpAdminUrl(document, location.href, `plugins.php?plugin_status=${status}`)
  const res = await fetch(url.href, { credentials: 'include', cache: 'no-store' })
  if (!res.ok) throw new Error(`plugins.php: HTTP ${res.status}`)
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
  if (!new URL(res.url).pathname.endsWith('/plugins.php') || !doc.querySelector('#the-list')) {
    throw new Error('plugins.php not available, sign in to WordPress first')
  }
  return Array.from(doc.querySelectorAll<HTMLElement>(SELECTOR))
}

// Without any mu-plugin WordPress shows the regular list instead; only those rows have a checkbox.
function isRegular(row: HTMLElement): boolean {
  return row.querySelector('input[type="checkbox"]') !== null
}

async function muRows(): Promise<HTMLElement[]> {
  return (await pluginRows('mustuse')).filter(row => !isRegular(row))
}

function versionOf(row: HTMLElement): string {
  const version = row.querySelector('.plugin-version-author-uri')?.textContent?.match(/\d+(?:\.\d+)+/)?.[0]
  return version ? ` (v${version})` : ''
}

export async function installWpSecurity(install: () => void): Promise<void> {
  showToast('Checking mu-plugins…', '')
  let mu: HTMLElement[]
  let regular: HTMLElement[]
  try {
    [mu, regular] = await Promise.all([muRows(), pluginRows('all')])
  } catch (e) {
    showErrorToast(`WP Security: ${(e as Error).message}`, '')
    return
  }
  // A second copy would declare the same functions again: fatal error on the whole site.
  const copy = mu.find(row => row.dataset.plugin !== FILE)
    ?? regular.find(row => isRegular(row) && row.dataset.slug === SLUG && row.classList.contains('active'))
  if (copy) {
    showErrorToast(`WP Security is already loaded from another file: ${copy.dataset.plugin}. Remove it first`, '')
    return
  }
  const current = mu[0]
  showChoice(
    current
      ? `${location.host}: WP Security is ALREADY in mu-plugins${versionOf(current)}. Overwrite it?`
      : `${location.host}: WP Security is NOT in mu-plugins. Install it?`,
    [
      { key: 'y', label: current ? 'overwrite' : 'install', run: install },
      { key: 'n', label: 'cancel', run: () => {} },
    ],
  )
}

// After the installer was activated: is the file really there?
export async function checkWpSecurityInstalled(): Promise<void> {
  // wp_die() page of the installer: the reason is on the page.
  if (document.body.id === 'error-page') { showErrorToast('WP Security: install failed', ''); return }
  try {
    const row = (await muRows()).find(row => row.dataset.plugin === FILE)
    showToast(row ? `WP Security is in mu-plugins${versionOf(row)}` : 'WP Security not found in mu-plugins', '', !row)
  } catch (e) {
    showErrorToast(`WP Security: ${(e as Error).message}`, '')
  }
}
