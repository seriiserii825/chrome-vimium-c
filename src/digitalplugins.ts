import { showChoice } from './choice'
import { readText } from './clipboard'
import { showToast } from './toast'

// `dgpl`: on a digital.altuofianco.com maintenance operation, set "plugins updated" to
// "Tutti", fill the plugin notes with the plugin names from the clipboard (copied by
// `wua`) and press "Save and stay". Nothing on the page is touched if a check fails.
const HOST = 'digital.altuofianco.com'
const PATH = /^\/maintenance-operations\/\d+\/edit\/?$/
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

export async function fillDigitalPlugins(): Promise<void> {
  if (location.hostname !== HOST || !PATH.test(location.pathname)) {
    error(`Works only on ${HOST}/maintenance-operations/<id>/edit`)
    return
  }
  let text: string
  try { text = await readText() } catch { error("Can't read clipboard"); return }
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
