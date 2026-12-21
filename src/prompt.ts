let backdrop: HTMLElement | null = null

// `options`: numbered list shown under the input; the row whose 1-based number is typed is highlighted,
// clicking a row confirms its number. `upTo`: highlight every row from 1 to the typed number.
export function showPrompt(label: string, initialValue: string, onConfirm: (value: string) => void, options: string[] = [], upTo = false): void {
  if (backdrop) return

  backdrop = document.createElement('div')
  backdrop.id = 'bs-vimium-prompt-backdrop'

  const panel = document.createElement('div')
  panel.id = 'bs-vimium-prompt'

  const labelEl = document.createElement('div')
  labelEl.id = 'bs-vimium-prompt-label'
  labelEl.textContent = label

  const input = document.createElement('input')
  input.id = 'bs-vimium-prompt-input'
  input.type = 'text'
  input.value = initialValue
  input.spellcheck = false

  input.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Enter') {
      const val = input.value.trim()
      hidePrompt()
      if (val) onConfirm(val)
    }
  })

  panel.appendChild(labelEl)
  panel.appendChild(input)

  if (options.length) {
    const list = document.createElement('div')
    list.id = 'bs-vimium-prompt-list'
    const rows = options.map((text, i) => {
      const row = document.createElement('div')
      row.className = 'bs-vimium-prompt-row'
      const num = document.createElement('span')
      num.className = 'bs-vimium-prompt-num'
      num.textContent = String(i + 1)
      const name = document.createElement('span')
      name.textContent = text
      row.append(num, name)
      row.addEventListener('mousedown', (e) => e.preventDefault())
      row.addEventListener('click', () => { hidePrompt(); onConfirm(String(i + 1)) })
      list.appendChild(row)
      return row
    })
    const highlight = () => {
      const index = Number(input.value.trim()) - 1
      rows.forEach((row, i) => row.classList.toggle('bs-active', upTo ? i <= index : i === index))
      rows[index]?.scrollIntoView({ block: 'nearest' })
    }
    input.addEventListener('input', highlight)
    highlight()
    panel.appendChild(list)
  }

  backdrop.appendChild(panel)

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) hidePrompt()
  })

  document.documentElement.appendChild(backdrop)

  requestAnimationFrame(() => {
    input.focus()
    input.select()
  })
}

export function hidePrompt(): void {
  backdrop?.remove()
  backdrop = null
}

export function isPromptVisible(): boolean {
  return backdrop !== null
}
