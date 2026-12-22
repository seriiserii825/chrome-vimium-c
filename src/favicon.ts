import { showErrorToast, showToast } from './toast'

// Icon size used for ranking: SVG scales, so it wins; links without `sizes` go last.
function iconSize(link: HTMLLinkElement): number {
  if (link.type === 'image/svg+xml' || /\.svg($|[?#])/i.test(link.href)) return Infinity
  const sizes = (link.getAttribute('sizes') ?? '').toLowerCase()
  if (sizes.includes('any')) return Infinity
  return Math.max(0, ...sizes.split(/\s+/).map((s) => parseInt(s, 10) || 0))
}

// Favicon URLs, best first: <link rel="icon"> by size, /favicon.ico, then apple-touch-icon.
function getFaviconUrls(): string[] {
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel][href]'))
  const byRel = (rels: string[]) => links
    .filter((link) => link.rel.toLowerCase().split(/\s+/).some((rel) => rels.includes(rel)))
    .map((link) => ({ url: link.href, size: iconSize(link) }))
    .sort((a, b) => (a.size === b.size ? 0 : b.size - a.size))
    .map((icon) => icon.url)
  const urls = [
    ...byRel(['icon']),
    new URL('/favicon.ico', location.href).href,
    ...byRel(['apple-touch-icon', 'apple-touch-icon-precomposed']),
  ]
  return [...new Set(urls)].filter((url) => /^(https?|data):/i.test(url))
}

// `Ifd`: background downloads the first URL that really is an image.
export function downloadFavicon(): void {
  if (!/^https?:$/.test(location.protocol)) { showErrorToast('No favicon on this page'); return }
  const name = `${location.hostname.replace(/^www\./, '')}-favicon`
  chrome.runtime.sendMessage({ type: 'downloadFavicon', urls: getFaviconUrls(), name }, (res?: { filename?: string; error?: string }) => {
    if (chrome.runtime.lastError || !res?.filename) {
      showErrorToast(res?.error ?? chrome.runtime.lastError?.message ?? 'download failed', 'Favicon: ')
      return
    }
    showToast(res.filename, 'Downloading: ')
  })
}
