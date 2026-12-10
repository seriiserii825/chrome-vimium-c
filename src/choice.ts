// Small key-driven choice dialog (m / o / n). Listens on window in the capture phase so
// content.ts never sees these keys.
export type Choice = { key: string; label: string; run: () => void }

// `onCancel`: n, Escape or q.
export function showChoice(message: string, options: Choice[], onCancel?: () => void): void {
  document.getElementById('bs-choice')?.remove()
  const el = document.createElement('div')
  el.id = 'bs-choice'

  const msg = document.createElement('div')
  msg.id = 'bs-choice-msg'
  msg.textContent = message
  el.appendChild(msg)

  for (const o of options) {
    const btn = document.createElement('button')
    btn.className = 'bs-choice-btn'
    btn.innerHTML = '<span></span>'
    btn.querySelector('span')!.textContent = o.key
    btn.append(` ${o.label}`)
    btn.addEventListener('click', () => pick(o))
    el.appendChild(btn)
  }

  function close(): void {
    el.remove()
    window.removeEventListener('keydown', onKey, true)
  }

  function pick(o: Choice): void {
    close()
    o.run()
    if (o.key === 'n') onCancel?.()
  }

  function onKey(e: KeyboardEvent): void {
    e.preventDefault()
    e.stopImmediatePropagation()
    if (e.key === 'Escape' || e.key === 'q') { close(); onCancel?.(); return }
    const o = options.find(o => o.key === e.key.toLowerCase())
    if (o) pick(o)
  }

  window.addEventListener('keydown', onKey, true)
  document.documentElement.appendChild(el)
}
