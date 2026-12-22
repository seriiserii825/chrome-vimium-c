import { writeText } from './clipboard'
import { flashAll } from './fontlist'
import { showErrorToast, showToast } from './toast'

// Sco — panel of the page's colors: used by visible elements first, then the ones that are only
// declared in the CSS. The input owns the keyboard (content.ts ignores keys while it's open):
// typing filters, Tab/↓/Ctrl+J next, Shift+Tab/↑/Ctrl+K previous, PgDn/PgUp ±5,
// Enter copy hex, Shift+Enter show on page, Escape close.

export type StyledElement = HTMLElement | SVGElement

const ROLES = ['text', 'background', 'gradient', 'border', 'shadow', 'fill', 'stroke'] as const
type Role = typeof ROLES[number]

export interface Color {
  hex: string
  css: string
}

interface ColorUse extends Color {
  roles: Map<Role, number>
  elements: Set<StyledElement>
}

interface UnusedColor extends Color {
  places: Set<string> // selectors / CSS variables declaring it
}

interface ColorItem {
  hex: string
  use: ColorUse | null // null = not used
  row: HTMLElement
  text: string // lowercase haystack for the filter
}

interface Group {
  title: HTMLElement
  label: string
  items: ColorItem[]
}

let backdrop: HTMLElement | null = null
let input: HTMLInputElement | null = null
let counter: HTMLElement | null = null
let groups: Group[] = []
let shown: ColorItem[] = [] // items matching the filter, in display order
let selected = 0 // index into `shown`

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'defs', 'clipPath', 'mask', 'symbol'])
const FIELD_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])
const SVG_SHAPES = 'path, circle, ellipse, rect, line, polyline, polygon, text, tspan, use'
const SIDES = ['top', 'right', 'bottom', 'left']
// Colors inside a longer value (gradient, shadow): rgb(), rgba(), oklch(), color(srgb …) etc.
const COLOR_FN = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/gi
const NOT_COLORS = new Set(['inherit', 'initial', 'unset', 'revert', 'currentcolor', 'transparent'])

let canvasCtx: CanvasRenderingContext2D | null = null
const parseCache = new Map<string, Color | null>()

function parseRgb(value: string): number[] | null {
  const m = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(value)
  return m && [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3]), m[4] === undefined ? 1 : +m[4]]
}

// Canvas serializes hex / named / hsl colors to #rrggbb or rgba(); lab / oklch / color()
// are converted to sRGB by painting one pixel.
function toRgba(value: string): number[] | null {
  const rgb = parseRgb(value)
  if (rgb) return rgb
  if (!CSS.supports('color', value)) return null
  canvasCtx ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!canvasCtx) return null
  canvasCtx.clearRect(0, 0, 1, 1)
  canvasCtx.fillStyle = value
  const serialized = canvasCtx.fillStyle
  if (/^#[\da-f]{6}$/i.test(serialized)) {
    return [1, 3, 5].map((i) => parseInt(serialized.slice(i, i + 2), 16)).concat(1)
  }
  const parsed = parseRgb(serialized)
  if (parsed) return parsed
  canvasCtx.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = canvasCtx.getImageData(0, 0, 1, 1).data
  return [r, g, b, Math.round(a / 2.55) / 100]
}

// null = not a color ("none", url(...)) or fully transparent
export function parseColor(value: string): Color | null {
  const cached = parseCache.get(value)
  if (cached !== undefined) return cached
  const rgba = toRgba(value)
  let color: Color | null = null
  if (rgba && rgba[3] > 0) {
    const [r, g, b, a] = rgba
    const channels = a < 1 ? [r, g, b, Math.round(a * 255)] : [r, g, b]
    color = {
      hex: `#${channels.map((c) => c.toString(16).padStart(2, '0')).join('')}`,
      css: a < 1 ? `rgba(${r}, ${g}, ${b}, ${a})` : `rgb(${r}, ${g}, ${b})`,
    }
  }
  parseCache.set(value, color)
  return color
}

function hasOwnText(el: Element): boolean {
  if (FIELD_TAGS.has(el.tagName)) return true
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim()) return true
  }
  return false
}

// Colors of one element (with its ::before / ::after), each color + role pair once
export function elementColors(el: StyledElement): { role: Role; color: Color }[] {
  const found = new Map<string, { role: Role; color: Color }>()
  const add = (role: Role, value: string): void => {
    const color = parseColor(value)
    if (color) found.set(`${role} ${color.hex}`, { role, color })
  }
  const addAll = (role: Role, value: string): void => {
    for (const c of value.match(COLOR_FN) ?? []) add(role, c)
  }
  const addText = (cs: CSSStyleDeclaration): void => {
    add('text', cs.color)
    addAll('shadow', cs.textShadow)
  }
  const addBox = (cs: CSSStyleDeclaration): void => {
    add('background', cs.backgroundColor)
    if (cs.backgroundImage.includes('gradient(')) addAll('gradient', cs.backgroundImage)
    addAll('shadow', cs.boxShadow)
    for (const side of SIDES) {
      // computed width is 0 when the border style is none / hidden
      if (parseFloat(cs.getPropertyValue(`border-${side}-width`)) > 0) {
        add('border', cs.getPropertyValue(`border-${side}-color`))
      }
    }
  }

  const cs = getComputedStyle(el)
  if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) {
    if (el.matches(SVG_SHAPES)) {
      add('fill', cs.fill)
      if (parseFloat(cs.strokeWidth) > 0) add('stroke', cs.stroke)
    }
    return [...found.values()]
  }

  if (hasOwnText(el)) addText(cs)
  const rect = el.getBoundingClientRect()
  if (rect.width > 0 && rect.height > 0) addBox(cs)

  for (const pseudo of ['::before', '::after']) {
    const ps = getComputedStyle(el, pseudo)
    if (ps.content === 'none' || ps.content === 'normal' || ps.display === 'none') continue
    if (/^"[^"]*\S[^"]*"/.test(ps.content)) addText(ps)
    addBox(ps)
  }
  return [...found.values()]
}

// Background color of the nearest ancestor that has one
export function backgroundBehind(el: Element): Color | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const color = parseColor(getComputedStyle(p).backgroundColor)
    if (color) return color
  }
  return null
}

function collectUsed(): ColorUse[] {
  const map = new Map<string, ColorUse>()
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT, (node) => {
    const el = node as Element
    return SKIP_TAGS.has(el.tagName) || el.matches('[id^="bs-"], [class^="bs-"]:not(.bs-clicked-link)')
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT
  })

  for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
    if (!(node instanceof HTMLElement || node instanceof SVGElement)) continue
    if (node.checkVisibility && !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    for (const { role, color } of elementColors(node)) {
      let use = map.get(color.hex)
      if (!use) {
        use = { ...color, roles: new Map(), elements: new Set() }
        map.set(color.hex, use)
      }
      use.roles.set(role, (use.roles.get(role) ?? 0) + 1)
      use.elements.add(node)
    }
  }

  return [...map.values()].sort((a, b) => b.elements.size - a.elements.size)
}

function colorsInValue(prop: string, raw: string): string[] {
  const value = raw
    .replace(/url\([^)]*\)|"[^"]*"|'[^']*'/g, ' ')
    // Tailwind style: rgb(59 130 246 / var(--tw-bg-opacity)) → the opaque color
    .replace(/\s*[/,]\s*var\([^()]*\)\s*\)/g, ')')
    .trim()
  if (/^[a-z]+$/i.test(value)) {
    const canBeColor = prop.startsWith('--') || prop.includes('color') || prop === 'fill' || prop === 'stroke'
    return canBeColor && !NOT_COLORS.has(value.toLowerCase()) ? [value] : []
  }
  return [...(value.match(COLOR_FN) ?? []), ...(value.match(/#[\da-f]{3,8}\b/gi) ?? [])]
}

// Colors declared in the stylesheets that no visible element uses. Cross-origin sheets
// can't be read: `unreadable` counts them.
function collectUnused(used: Set<string>): { colors: UnusedColor[]; unreadable: number } {
  const map = new Map<string, UnusedColor>()
  let unreadable = 0

  const readStyle = (style: CSSStyleDeclaration, place: string): void => {
    for (const prop of Array.from(style)) {
      for (const value of colorsInValue(prop, style.getPropertyValue(prop))) {
        const color = parseColor(value)
        if (!color || used.has(color.hex)) continue
        let entry = map.get(color.hex)
        if (!entry) {
          entry = { ...color, places: new Set() }
          map.set(color.hex, entry)
        }
        entry.places.add(prop.startsWith('--') ? prop : place)
      }
    }
  }

  const readSheet = (sheet: CSSStyleSheet): void => {
    const owner = sheet.ownerNode
    if (owner instanceof HTMLStyleElement && owner.textContent?.includes('#bs-vimium-toast')) return // our own CSS
    let rules: CSSRuleList
    try { rules = sheet.cssRules } catch { unreadable++; return }
    readRules(rules, '')
  }

  const readRules = (rules: CSSRuleList, parent: string): void => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSImportRule) {
        if (rule.styleSheet) readSheet(rule.styleSheet)
        continue
      }
      let place = parent
      if (rule instanceof CSSStyleRule) place = rule.selectorText
      else if (rule instanceof CSSKeyframesRule) place = `@keyframes ${rule.name}`
      if (rule instanceof CSSStyleRule || rule instanceof CSSKeyframeRule) readStyle(rule.style, place)
      // @media, @supports, @layer, @keyframes and nested rules
      const inner = (rule as Partial<CSSGroupingRule>).cssRules
      if (inner?.length) readRules(inner, place)
    }
  }

  for (const sheet of [...Array.from(document.styleSheets), ...Array.from(document.adoptedStyleSheets ?? [])]) {
    readSheet(sheet)
  }
  return { colors: [...map.values()].sort((a, b) => b.places.size - a.places.size), unreadable }
}

function highlight(use: ColorUse): void {
  // outline has no effect on shapes inside an <svg>: mark the whole icon
  const targets = [...new Set([...use.elements].map((el) =>
    (el instanceof SVGElement ? el.ownerSVGElement : null) ?? el))]
  targets[0]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  flashAll(targets)
}

function copyHex(hex: string): void {
  writeText(hex)
    .then(() => showToast(hex), () => showErrorToast('Could not copy color'))
    .finally(() => input?.focus()) // the HTTP copy fallback takes the focus
}

function showOnPage(item: ColorItem): void {
  if (!item.use) { showToast('Not used by visible elements', ''); return }
  hideColorList()
  highlight(item.use)
}

function addSpan(parent: HTMLElement, cls: string, text: string): void {
  const span = document.createElement('span')
  span.className = cls
  span.textContent = text
  parent.appendChild(span)
}

function buildRow(color: Color, use: ColorUse | null, details: string, search: string): ColorItem {
  const row = document.createElement('div')
  row.className = 'bs-colors-row'

  const swatch = document.createElement('span')
  swatch.className = 'bs-colors-swatch'
  const paint = document.createElement('span')
  paint.style.background = color.css
  swatch.appendChild(paint)

  const info = document.createElement('div')
  info.className = 'bs-colors-info'
  const top = document.createElement('div')
  addSpan(top, 'bs-colors-hex', color.hex)
  addSpan(top, 'bs-colors-css', color.css)
  const where = document.createElement('div')
  where.className = 'bs-colors-roles'
  where.textContent = details
  where.title = details
  info.append(top, where)
  row.append(swatch, info)

  const item: ColorItem = {
    hex: color.hex,
    use,
    row,
    text: `${color.hex} ${color.css} ${search}`.toLowerCase(),
  }

  if (use) {
    const show = document.createElement('button')
    show.className = 'bs-colors-show'
    show.textContent = `${use.elements.size} el`
    show.title = 'Scroll to first use and highlight all'
    show.addEventListener('click', (e) => {
      e.stopPropagation()
      showOnPage(item)
    })
    row.appendChild(show)
  }

  row.addEventListener('click', () => copyHex(item.hex))
  row.addEventListener('mousemove', () => {
    const i = shown.indexOf(item)
    if (i !== selected) select(i, false)
  })
  return item
}

function addGroup(body: HTMLElement, label: string, items: ColorItem[]): void {
  const title = document.createElement('div')
  title.className = 'bs-colors-section'
  body.append(title, ...items.map((it) => it.row))
  groups.push({ title, label, items })
}

// Every space-separated term must appear somewhere in the row.
function applyFilter(): void {
  const terms = (input?.value ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  shown = []
  let total = 0
  for (const group of groups) {
    const before = shown.length
    for (const it of group.items) {
      const match = terms.every((t) => it.text.includes(t))
      it.row.style.display = match ? '' : 'none'
      if (match) shown.push(it)
    }
    const count = shown.length - before
    group.title.textContent = `${group.label} (${count})`
    group.title.style.display = count ? '' : 'none'
    total += group.items.length
  }
  if (counter) counter.textContent = `${shown.length}/${total}`
  select(0, true)
}

function select(index: number, scroll: boolean): void {
  if (index < 0) return
  backdrop?.querySelector('.bs-colors-selected')?.classList.remove('bs-colors-selected')
  if (!shown.length) return
  selected = Math.min(shown.length - 1, index)
  const { row } = shown[selected]
  row.classList.add('bs-colors-selected')
  if (!scroll) return
  if (selected === 0) row.parentElement?.scrollTo(0, 0) // keep the group title in view
  else row.scrollIntoView({ block: 'nearest' })
}

// Tab/arrows wrap around; page jumps clamp.
function move(delta: number, wrap: boolean): void {
  const n = shown.length
  if (!n) return
  select(wrap ? (selected + delta + n) % n : Math.max(0, selected + delta), true)
}

function onKeydown(e: KeyboardEvent): void {
  e.stopPropagation()
  const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey
  const handled = (): void => e.preventDefault()

  if (e.key === 'Escape' || (e.ctrlKey && e.code === 'BracketLeft')) { handled(); hideColorList(); return }
  if (e.key === 'Enter') {
    handled()
    const item = shown[selected]
    if (!item) return
    if (e.shiftKey) showOnPage(item)
    else copyHex(item.hex)
    return
  }
  if (e.key === 'Tab') { handled(); move(e.shiftKey ? -1 : 1, true); return }
  if (e.key === 'ArrowDown' || (ctrl && e.code === 'KeyJ')) { handled(); move(1, true); return }
  if (e.key === 'ArrowUp' || (ctrl && e.code === 'KeyK')) { handled(); move(-1, true); return }
  if (e.key === 'PageDown') { handled(); move(5, false); return }
  if (e.key === 'PageUp') { handled(); move(-5, false) }
}

export function showColorList(onPick: () => void): void {
  if (backdrop) return

  const used = collectUsed()
  const unused = collectUnused(new Set(used.map((c) => c.hex)))

  backdrop = document.createElement('div')
  backdrop.id = 'bs-colors-backdrop'

  const panel = document.createElement('div')
  panel.id = 'bs-colors-panel'

  const header = document.createElement('div')
  header.id = 'bs-colors-header'
  const title = document.createElement('span')
  title.textContent = 'Colors'
  input = document.createElement('input')
  input.id = 'bs-colors-input'
  input.type = 'text'
  input.spellcheck = false
  input.autocomplete = 'off'
  input.placeholder = 'Search hex, rgb, text, border, .selector, --variable…'
  input.addEventListener('input', applyFilter)
  input.addEventListener('keydown', onKeydown)
  counter = document.createElement('span')
  counter.id = 'bs-colors-counter'
  const closeBtn = document.createElement('button')
  closeBtn.id = 'bs-colors-close'
  closeBtn.textContent = '×'
  closeBtn.addEventListener('click', hideColorList)
  const pickBtn = document.createElement('button')
  pickBtn.id = 'bs-colors-pick'
  pickBtn.className = 'bs-colors-show'
  pickBtn.textContent = 'Pick'
  pickBtn.title = 'Pick an element on the page (Scp)'
  pickBtn.addEventListener('click', () => {
    hideColorList()
    onPick()
  })
  header.append(title, input, counter, pickBtn, closeBtn)

  const body = document.createElement('div')
  body.id = 'bs-colors-body'
  addGroup(body, 'Used', used.map((c) => {
    const roles = ROLES.filter((r) => c.roles.has(r)).map((r) => `${r} ${c.roles.get(r)}`).join(' · ')
    return buildRow(c, c, roles, roles)
  }))
  addGroup(body, 'Not used — only in CSS', unused.colors.map((c) => {
    const places = [...c.places]
    const more = places.length > 3 ? ` (+${places.length - 3} more)` : ''
    return buildRow(c, null, places.slice(0, 3).join(' · ') + more, places.join(' '))
  }))
  if (unused.unreadable) {
    const note = document.createElement('div')
    note.className = 'bs-colors-empty'
    note.textContent = `Stylesheets from other domains that can't be read: ${unused.unreadable}. Their unused colors are not listed.`
    body.appendChild(note)
  }

  const footer = document.createElement('div')
  footer.id = 'bs-colors-footer'
  footer.textContent = 'Tab/↓ next · Shift+Tab/↑ prev · Enter copy hex · Shift+Enter show on page · Esc close'

  panel.append(header, body, footer)
  // Keep keyboard focus in the input: content.ts ignores keys while the panel is open.
  panel.addEventListener('mousedown', (e) => {
    if (e.target !== input) e.preventDefault()
  })
  backdrop.appendChild(panel)
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) hideColorList()
  })
  document.documentElement.appendChild(backdrop)
  applyFilter()
  input.focus()
}

export function hideColorList(): void {
  backdrop?.remove()
  backdrop = null
  input = null
  counter = null
  groups = []
  shown = []
  selected = 0
}

export function isColorListVisible(): boolean {
  return backdrop !== null
}
