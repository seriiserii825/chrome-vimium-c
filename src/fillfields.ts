import fieldsCsv from '../random_fields.csv?raw'
import { showToast } from './toast'

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

const SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'file', 'password'])

// `foo[]` (checkbox groups, multi selects) is listed in the CSV as `foo`
const normalize = (name: string) => name.trim().replace(/\[\]$/, '').toLowerCase()

// random_fields.csv: field name, then its possible values
const VALUES = new Map<string, string[]>(
  fieldsCsv.split(/\r?\n/).flatMap((line): Array<[string, string[]]> => {
    const [name, ...values] = line.split(',').map(s => s.trim())
    const filled = values.filter(v => v)
    return name && filled.length > 0 ? [[normalize(name), filled]] : []
  }),
)

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function emitChange(el: Field): void {
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

// CSV values of selects are often placeholders ("option1") → fall back to one of the real options
function fillSelect(el: HTMLSelectElement, value: string, pick: number): boolean {
  const options = Array.from(el.options).filter(o => o.value !== '' && !o.disabled)
  if (options.length === 0) return false
  const option = options.find(o => same(o.value, value) || same(o.text, value)) ?? options[pick % options.length]
  el.value = option.value
  emitChange(el)
  return true
}

// Radios are filled once per group, from its first enabled radio
function fillRadio(el: HTMLInputElement, value: string, pick: number, fields: Field[]): boolean {
  const group = fields.filter((f): f is HTMLInputElement =>
    f instanceof HTMLInputElement && f.type === 'radio' && f.name === el.name && f.form === el.form)
  if (group[0] !== el) return false
  const radio = group.find(r => same(r.value, value)) ?? group[pick % group.length]
  if (!radio.checked) radio.click()
  return true
}

function showFilled(filled: number): void {
  showToast(filled > 0 ? `Filled ${filled} field${filled === 1 ? '' : 's'}` : 'No fields to fill on this page', '')
}

// Anti-spam traps that count as rendered (e.g. Honeypot for CF7: a 1x1px clipped wrapper).
// Filling one makes the form answer "spam"
const HONEYPOT_RE = /honey-?_?pot/i

function isHoneypot(el: Field): boolean {
  return HONEYPOT_RE.test(`${el.name} ${el.id}`) || el.closest('[class*="honeypot" i]:not(form, body, html)') !== null
}

function isVisuallyHidden(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect()
  if (rect.right + window.scrollX <= 0 || rect.bottom + window.scrollY <= 0) return true
  for (let node: HTMLElement | null = el; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node)
    // overflow / width don't apply to these
    if (style.display === 'inline' || style.display === 'contents') continue
    const { width, height } = node.getBoundingClientRect()
    if ((width <= 1 || height <= 1) && (node === el || style.overflow !== 'visible')) return true
  }
  return false
}

function fillText(el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean {
  if (el.readOnly) return false
  // Not rendered: closed popups and honeypots
  if (!el.checkVisibility({ checkVisibilityCSS: true }) || isVisuallyHidden(el)) return false
  // <input type="date"> only takes yyyy-mm-dd
  el.value = el.type === 'date' ? value.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1') : value
  emitChange(el)
  return el.value !== ''
}

function fillField(el: Field, value: string, pick: number, fields: Field[]): boolean {
  if (isHoneypot(el)) return false
  if (el instanceof HTMLSelectElement) return fillSelect(el, value, pick)
  if (el.type === 'radio') return fillRadio(el as HTMLInputElement, value, pick, fields)
  if (el.type === 'checkbox') {
    if (!same(el.value, value)) return false
    if (!(el as HTMLInputElement).checked) el.click()
    return true
  }
  return fillText(el, value)
}

export function fillFields(): void {
  const fields = Array.from(document.querySelectorAll<Field>('input[name], textarea[name], select[name]'))
    .filter(el => !el.disabled && !SKIP_TYPES.has(el.type) && VALUES.has(normalize(el.name)))
  // One column for the whole page, so name / surname / city / cap belong together
  const pick = Math.floor(Math.random() * Math.max(...Array.from(VALUES.values(), v => v.length)))
  let filled = 0
  for (const el of fields) {
    const values = VALUES.get(normalize(el.name))!
    if (fillField(el, values[pick % values.length], pick, fields)) filled++
  }
  showFilled(filled)
}

// Types that don't take free text; writing to them would only clear or distort the current value
const PROVA_SKIP_TYPES = new Set([...SKIP_TYPES, 'checkbox', 'range', 'color', 'time', 'month', 'week', 'datetime-local'])

function provaValue(el: Field): string {
  if (el.type === 'number') return (el as HTMLInputElement).min || '1'
  if (el.type === 'date') return new Date().toISOString().slice(0, 10)
  if (el.type === 'url') return 'https://prova.com'
  // Type first: the name is only a hint for fields declared as plain text
  if (el.type === 'email') return 'prova@mail.com'
  if (el.type === 'tel') return '443344'
  if (el instanceof HTMLInputElement) {
    if (/mail/i.test(el.name)) return 'prova@mail.com'
    if (/(^|[^a-z])(tel|cell)([^a-z]|$)|telefono|cellulare|phone|mobile/i.test(el.name)) return '443344'
  }
  return 'prova'
}

// Same test values in every field, whatever its name
export function fillFieldsProva(): void {
  const fields = Array.from(document.querySelectorAll<Field>('input, textarea, select'))
    .filter(el => !el.disabled && !PROVA_SKIP_TYPES.has(el.type) && !el.closest('[id^="bs-"]'))
  let filled = 0
  for (const el of fields) {
    if (fillField(el, provaValue(el), 0, fields)) filled++
  }
  showFilled(filled)
}
