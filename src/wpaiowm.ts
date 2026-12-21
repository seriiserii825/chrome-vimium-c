import { showErrorToast } from './toast'
import { wpAdminUrl } from './wpphp'

// All-in-One WP Migration: every action on it (`wab`, `wat`, `wami`) works only with this version.
export const AIOWM_PLUGIN = 'all-in-one-wp-migration'
export const AIOWM_NAME = 'All-in-One WP Migration'
export const AIOWM_VERSION = '7.79'
export const AIOWM_ZIP = `~/Documents/plugins-wp/all-in-one-wp-migration-${AIOWM_VERSION.replace(/\./g, '-')}.zip`

// The plugin's row on plugins.php: "Versione 7.79 | Di: ServMask | …" (any admin language).
function installedVersion(doc: Document): string | null | undefined {
  const row = doc.querySelector(`tr[data-plugin^="${AIOWM_PLUGIN}/"]`)
    ?? doc.getElementById(`deactivate-${AIOWM_PLUGIN}`)?.closest('tr')
    ?? doc.getElementById(`activate-${AIOWM_PLUGIN}`)?.closest('tr')
  if (!row) return undefined
  const text = row.querySelector('.plugin-version-author-uri')?.textContent ?? ''
  return text.match(/\d+(?:\.\d+)+/)?.[0] ?? null
}

async function pluginsPage(): Promise<Document> {
  if (/\/wp-admin\/plugins\.php$/.test(location.pathname)) return document
  const url = wpAdminUrl(document, location.href, 'plugins.php')
  const res = await fetch(url.href, { credentials: 'include' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  if (!new URL(res.url).pathname.endsWith('/wp-admin/plugins.php')) throw new Error('not logged in?')
  return new DOMParser().parseFromString(await res.text(), 'text/html')
}

// Call before working with the plugin: false (and an error toast) unless the installed
// version is exactly AIOWM_VERSION.
export async function checkAiowmVersion(): Promise<boolean> {
  let doc: Document
  try {
    doc = await pluginsPage()
  } catch (e) {
    showErrorToast(`can't read plugins.php (${(e as Error).message})`, `${AIOWM_NAME}: `)
    return false
  }
  const version = installedVersion(doc)
  if (version === undefined) { showErrorToast('not installed', `${AIOWM_NAME}: `); return false }
  if (version !== AIOWM_VERSION) {
    showErrorToast(`version ${version ?? '?'} ≠ ${AIOWM_VERSION}`, `✗ ${AIOWM_NAME}: `)
    return false
  }
  return true
}
