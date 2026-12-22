import { writeText } from './clipboard'
import { backgroundBehind, elementColors } from './colorlist'
import type { Color, StyledElement } from './colorlist'
import { showErrorToast, showToast } from './toast'

// Scp — pick mode: the element under the mouse is outlined, a click shows a tooltip with its
// colors and a Copy button for each. The page doesn't get the clicks. Escape / q stops.
// The pick mode itself (startPick) is shared with Scf (textstyles.ts).

// Fills the tooltip for the clicked element
type FillTooltip = (tooltip: HTMLElement, el: StyledElement) => void

let outline: HTMLElement | null = null
let tooltip: HTMLElement | null = null
let fillTooltip: FillTooltip = fillColors

const BLOCKED = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'auxclick'] as const

function isOwn(e: Event): boolean {
  return !!tooltip && e.composedPath().includes(tooltip)
}

function targetOf(e: MouseEvent): StyledElement | null {
  const el = e.target
  return el instanceof HTMLElement || el instanceof SVGElement ? el : null
}

function onMove(e: MouseEvent): void {
  if (!outline) return
  const el = isOwn(e) ? null : targetOf(e)
  outline.style.display = el ? 'block' : 'none'
  if (!el) return
  const rect = el.getBoundingClientRect()
  outline.style.left = `${rect.left}px`
  outline.style.top = `${rect.top}px`
  outline.style.width = `${rect.width}px`
  outline.style.height = `${rect.height}px`
}

function block(e: Event): void {
  if (isOwn(e)) return
  e.preventDefault()
  e.stopImmediatePropagation()
}

function onClick(e: MouseEvent): void {
  if (isOwn(e)) return
  block(e)
  const el = targetOf(e)
  if (el) showTooltip(el, e.clientX, e.clientY)
}

function onScroll(): void {
  if (outline) outline.style.display = 'none'
}

function addRow(parent: HTMLElement, role: string, color: Color): void {
  const row = document.createElement('div')
  row.className = 'bs-colorpick-row'
  const swatch = document.createElement('span')
  swatch.className = 'bs-colors-swatch'
  const paint = document.createElement('span')
  paint.style.background = color.css
  swatch.appendChild(paint)
  const hex = document.createElement('span')
  hex.className = 'bs-colors-hex'
  hex.textContent = color.hex
  hex.title = color.css
  const label = document.createElement('span')
  label.className = 'bs-colorpick-role'
  label.textContent = role
  const copy = document.createElement('button')
  copy.className = 'bs-colors-show'
  copy.textContent = 'Copy'
  copy.addEventListener('click', () => {
    writeText(color.hex).then(() => showToast(color.hex), () => showErrorToast('Could not copy color'))
  })
  row.append(swatch, hex, label, copy)
  parent.appendChild(row)
}

function fillColors(tooltip: HTMLElement, el: StyledElement): void {
  // One row per color: "text, border"
  const byHex = new Map<string, { color: Color; roles: string[] }>()
  const add = (role: string, color: Color): void => {
    const entry = byHex.get(color.hex)
    if (!entry) byHex.set(color.hex, { color, roles: [role] })
    else if (!entry.roles.includes(role)) entry.roles.push(role)
  }
  const own = elementColors(el)
  for (const { role, color } of own) add(role, color)
  if (!own.some(({ role }) => role === 'background' || role === 'gradient')) {
    const behind = backgroundBehind(el)
    if (behind) add('background of parent', behind)
  }

  for (const { color, roles } of byHex.values()) addRow(tooltip, roles.join(', '), color)
  if (byHex.size === 0) {
    const empty = document.createElement('div')
    empty.className = 'bs-colorpick-role'
    empty.textContent = 'No colors on this element'
    tooltip.appendChild(empty)
  }
}

function showTooltip(el: StyledElement, x: number, y: number): void {
  tooltip?.remove()
  tooltip = document.createElement('div')
  tooltip.id = 'bs-colorpick-tooltip'
  fillTooltip(tooltip, el)
  document.documentElement.appendChild(tooltip)
  const { width, height } = tooltip.getBoundingClientRect()
  tooltip.style.left = `${Math.max(8, Math.min(x + 12, window.innerWidth - width - 8))}px`
  tooltip.style.top = `${Math.max(8, Math.min(y + 12, window.innerHeight - height - 8))}px`
}

export function startPick(message: string, fill: FillTooltip): void {
  stopColorPick()
  fillTooltip = fill
  outline = document.createElement('div')
  outline.id = 'bs-colorpick-outline'
  document.documentElement.appendChild(outline)
  window.addEventListener('mousemove', onMove, true)
  window.addEventListener('click', onClick, true)
  window.addEventListener('scroll', onScroll, true)
  for (const type of BLOCKED) window.addEventListener(type, block, true)
  showToast(message, '')
}

export function startColorPick(): void {
  startPick('Click an element to see its colors · Esc to stop', fillColors)
}

export function stopColorPick(): void {
  outline?.remove()
  outline = null
  tooltip?.remove()
  tooltip = null
  window.removeEventListener('mousemove', onMove, true)
  window.removeEventListener('click', onClick, true)
  window.removeEventListener('scroll', onScroll, true)
  for (const type of BLOCKED) window.removeEventListener(type, block, true)
}

export function isColorPickActive(): boolean {
  return outline !== null
}
