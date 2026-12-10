import { writeText } from './clipboard'
import { showToast } from './toast'
import { resolveOverlaps } from './classnames'

const MAX_LINKS = 1500

let overlay: HTMLElement | null = null
let tooltip: HTMLElement | null = null
let highlight: HTMLElement | null = null
let popup: HTMLElement | null = null
let popupLink: HTMLAnchorElement | null = null

interface Item {
  el: HTMLAnchorElement | HTMLAreaElement
  href: string
  top: number
  left: number
}

function collect(): Item[] {
  const items: Item[] = []
  for (const el of Array.from(document.body?.querySelectorAll<HTMLAnchorElement | HTMLAreaElement>('a[href], area[href]') ?? [])) {
    if (el.closest('[id^="bs-"]')) continue
    const rect = el.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) continue
    if (!el.checkVisibility({ visibilityProperty: true })) continue
    items.push({ el, href: el.getAttribute('href') ?? '', top: rect.top + scrollY, left: rect.left + scrollX })
    if (items.length >= MAX_LINKS) break
  }
  return items
}

function kind(el: HTMLAnchorElement | HTMLAreaElement): string {
  const raw = el.getAttribute('href') ?? ''
  if (raw.startsWith('#') || raw === '') return 'bs-href-anchor'
  if (!/^https?:$/.test(el.protocol)) return 'bs-href-other'
  return el.host === location.host ? 'bs-href-internal' : 'bs-href-external'
}

function describe(el: HTMLAnchorElement | HTMLAreaElement): string {
  const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ')
  const lines = [el.href]
  if (text) lines.push(`text: ${text.length > 120 ? text.slice(0, 120) + '…' : text}`)
  const rel = el.getAttribute('rel')
  if (rel) lines.push(`rel: ${rel}`)
  const target = el.getAttribute('target')
  if (target) lines.push(`target: ${target}`)
  lines.push('click to copy')
  return lines.join('\n')
}

function showFor(el: Element, line: HTMLElement): void {
  if (!tooltip || !highlight) return
  const rect = el.getBoundingClientRect()
  highlight.style.top = `${rect.top}px`
  highlight.style.left = `${rect.left}px`
  highlight.style.width = `${rect.width}px`
  highlight.style.height = `${rect.height}px`
  highlight.style.display = 'block'

  tooltip.textContent = describe(el as HTMLAnchorElement)
  tooltip.style.display = 'block'
  const lr = line.getBoundingClientRect()
  const tr = tooltip.getBoundingClientRect()
  let top = lr.bottom + 4
  if (top + tr.height > innerHeight) top = Math.max(0, lr.top - tr.height - 4)
  const left = Math.min(Math.max(0, lr.left), Math.max(0, innerWidth - tr.width - 4))
  tooltip.style.top = `${top}px`
  tooltip.style.left = `${left}px`
}

function hideTip(): void {
  if (tooltip) tooltip.style.display = 'none'
  if (highlight) highlight.style.display = 'none'
}

function makeBadge(item: Item): HTMLElement {
  const badge = document.createElement('div')
  badge.className = 'bs-cls-badge bs-href-badge'
  badge.style.top = `${Math.round(item.top)}px`
  badge.style.left = `${Math.round(item.left)}px`
  const line = document.createElement('div')
  line.className = `bs-cls-line ${kind(item.el)}`
  line.textContent = item.href || '(empty)'
  line.addEventListener('mouseenter', () => showFor(item.el, line))
  line.addEventListener('mouseleave', hideTip)
  line.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation() })
  line.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    writeText(item.el.href)
    showToast(item.el.href)
  })
  badge.appendChild(line)
  return badge
}

export function showLinkHrefs(): void {
  if (overlay) { hideLinkHrefs(); return }
  hideLinkHrefs()

  const items = collect()
  if (items.length === 0) { showToast('No visible links found', ''); return }
  items.sort((a, b) => a.top - b.top || a.left - b.left)

  overlay = document.createElement('div')
  overlay.id = 'bs-href-overlay'
  const badges = items.map(makeBadge)
  for (const b of badges) overlay.appendChild(b)

  highlight = document.createElement('div')
  highlight.id = 'bs-href-highlight'
  tooltip = document.createElement('div')
  tooltip.id = 'bs-href-tooltip'

  document.documentElement.appendChild(overlay)
  document.documentElement.appendChild(highlight)
  document.documentElement.appendChild(tooltip)
  resolveOverlaps(badges)

  addEventListener('scroll', hideTip, true)
  const capped = items.length >= MAX_LINKS ? ` (first ${MAX_LINKS})` : ''
  showToast(`${items.length} links${capped} — Esc / q to close`, '')
}

// `Sl`: popup with the full URL of one link, kept next to the link while scrolling.
export function showLinkHref(el: HTMLAnchorElement): void {
  hideLinkHrefs()

  highlight = document.createElement('div')
  highlight.id = 'bs-href-highlight'
  highlight.style.display = 'block'

  popup = document.createElement('div')
  popup.id = 'bs-href-popup'
  popup.textContent = describe(el)
  popup.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation() })
  popup.addEventListener('click', (e) => {
    e.stopPropagation()
    writeText(el.href)
    showToast(el.href)
  })

  popupLink = el
  document.documentElement.append(highlight, popup)
  placePopup()
  addEventListener('scroll', placePopup, true)
  addEventListener('resize', placePopup)
}

function placePopup(): void {
  if (!popup || !highlight || !popupLink) return
  const rect = popupLink.getBoundingClientRect()
  highlight.style.top = `${rect.top}px`
  highlight.style.left = `${rect.left}px`
  highlight.style.width = `${rect.width}px`
  highlight.style.height = `${rect.height}px`

  const { width, height } = popup.getBoundingClientRect()
  let top = rect.bottom + 6
  if (top + height > innerHeight - 8) top = rect.top - height - 6
  top = Math.max(8, Math.min(top, innerHeight - height - 8))
  const left = Math.max(8, Math.min(rect.left, innerWidth - width - 8))
  popup.style.top = `${top}px`
  popup.style.left = `${left}px`
}

export function hideLinkHrefs(): void {
  removeEventListener('scroll', placePopup, true)
  removeEventListener('resize', placePopup)
  popup?.remove()
  popup = null
  popupLink = null
  removeEventListener('scroll', hideTip, true)
  overlay?.remove()
  overlay = null
  tooltip?.remove()
  tooltip = null
  highlight?.remove()
  highlight = null
}

export function isLinkHrefsVisible(): boolean {
  return overlay !== null || popup !== null
}
