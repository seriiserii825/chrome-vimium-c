import { showChoice } from './choice'
import { readText } from './clipboard'
import { showToast } from './toast'

// Actions on a digital.altuofianco.com maintenance operation; both end with "Save and stay".
//  dgpl — "plugins updated" = "Tutti" + plugin names from the clipboard (copied by `wua`).
//  dgwp — WordPress and PHP versions from the clipboard (copied by `wp`) + three switches on.
// Nothing on the page is touched if the clipboard is wrong or a field is missing.
const HOST = 'digital.altuofianco.com'
const PATH = /^\/maintenance-operations\/\d+\/edit\/?$/
const SWITCHES = ['wordpress_updated', 'wordpress_last_version', 'comments_disabled']
const MAX_NAME_LENGTH = 100

function error(message: string): void {
  showToast(message, '✗ ')
}

// "Name, Name, Name" on one line → the names; null if the text is something else.
function parsePluginNames(text: string): string[] | null {
  const value = text.trim()
  if (!value || /[\r\n\t]|:\/\//.test(value)) return null
  const names = value.split(',').map(name => name.trim())
  const valid = names.every(name => /\p{L}/u.test(name) && name.length <= MAX_NAME_LENGTH)
  return valid ? names : null
}

function setValue(field: HTMLSelectElement | HTMLInputElement, value: string): void {
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new Event('change', { bubbles: true }))
}

function fillAndSave(names: string[]): void {
  const select = document.querySelector<HTMLSelectElement>('select[name="plugin_updated"]')
  const note = document.querySelector<HTMLInputElement>('input[name="plugin_note"]')
  const save = document.querySelector<HTMLButtonElement>('#save-stay-btn')
  const all = Array.from(select?.options ?? []).find(o => o.text.trim().toLowerCase() === 'tutti')
  if (!select || !all) { error('"Tutti" select (plugin_updated) not found'); return }
  if (!note) { error('Plugin notes input not found'); return }
  if (!save) { error('"Save and stay" button not found'); return }

  setValue(select, all.value)
  setValue(note, names.join(', '))
  showToast(`Saving ${names.length} plugin(s)…`, '')
  save.click()
}

// Clipboard text, or null (with an error toast) on another page / without clipboard access.
async function readForOperation(): Promise<string | null> {
  if (location.hostname !== HOST || !PATH.test(location.pathname)) {
    error(`Works only on ${HOST}/maintenance-operations/<id>/edit`)
    return null
  }
  try { return await readText() } catch { error("Can't read clipboard"); return null }
}

export async function fillDigitalPlugins(): Promise<void> {
  const text = await readForOperation()
  if (text === null) return
  const names = parsePluginNames(text)
  if (!names) { error('Clipboard has no comma-separated plugin names'); return }
  // One updated plugin is a list without commas; it can't be told from any other text.
  if (names.length === 1) {
    showChoice(`No commas in the clipboard. Save as a single plugin: "${names[0]}"?`, [
      { key: 'y', label: 'Yes', run: () => fillAndSave(names) },
      { key: 'n', label: 'No', run: () => {} },
    ])
    return
  }
  fillAndSave(names)
}

// The switch is a span with three states (yes / no / not set); the page's own click handler
// writes the state to the hidden input, so click until that input says "1".
async function switchOn(name: string): Promise<boolean> {
  const value = document.querySelector<HTMLInputElement>(`#${name}_val`)
  const toggle = document.querySelector<HTMLElement>(`.tristate-switch[data-target="${name}_val"]`)
  if (!value || !toggle) return false
  for (let clicks = 0; clicks < 3 && value.value !== '1'; clicks++) {
    toggle.click()
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  return value.value === '1'
}

export async function fillDigitalWp(): Promise<void> {
  const text = await readForOperation()
  if (text === null) return
  const match = text.trim().match(/^(\d+\.\d+[\w.+~-]*),\s*(\d+\.\d+[\w.+~-]*)$/)
  if (!match) { error('Clipboard is not "wp,php" versions (e.g. 6.4.2,8.2)'); return }

  const wp = document.querySelector<HTMLInputElement>('input[name="wordpress_version"]')
  const php = document.querySelector<HTMLInputElement>('input[name="php_version"]')
  const save = document.querySelector<HTMLButtonElement>('#save-stay-btn')
  if (!wp || !php) { error('Version inputs not found'); return }
  if (!save) { error('"Save and stay" button not found'); return }
  const missing = SWITCHES.find(name => !document.querySelector(`.tristate-switch[data-target="${name}_val"]`))
  if (missing) { error(`Switch ${missing} not found`); return }

  setValue(wp, match[1])
  setValue(php, match[2])
  for (const name of SWITCHES) {
    if (!await switchOn(name)) { error(`Not saved: could not turn on ${name}`); return }
  }
  showToast(`Saving WordPress ${match[1]}, PHP ${match[2]}…`, '')
  save.click()
}
