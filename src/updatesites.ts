// `Us`: checklist for updating a WordPress site. A small panel at the top-right that stays
// open across navigations and tabs of the same host until it is closed (×); `Us` hides / shows it.
// Clicking a step (or pressing its hotkey) runs the action and turns the step green;
// clicking the check circle only sets / clears the mark. It never takes the keyboard.
type Step = { hotkey: string; action: string; label: string }

const STEPS: Step[] = [
  { hotkey: 'wl', action: 'goAdminLogin', label: 'Login' },
  { hotkey: 'wab', action: 'makeWpBackup', label: 'Backup' },
  { hotkey: 'wwu', action: 'updateWpCore', label: 'Update WordPress' },
  { hotkey: 'wup', action: 'goWpUpdatesPlugins', label: 'Check site for updates' },
  { hotkey: 'wua', action: 'updateWpPlugins', label: 'Update all plugins' },
  { hotkey: 'wwt', action: 'updateWpTranslations', label: 'Update translations' },
  { hotkey: 'wsm', action: 'showWpSmtp', label: 'SMTP / ATF Email' },
  { hotkey: 'wvf', action: 'validateWpForms', label: 'Update forms' },
  { hotkey: 'wfe', action: 'editWpFormMail', label: 'Set form email' },
  { hotkey: 'wat', action: 'toggleWpMigration', label: 'Deactivate All-in-One' },
  { hotkey: 'wp', action: 'showWpPhp', label: 'WP and PHP versions' },
]

// chrome.storage.local, one key per host: present = the panel is open there.
// Not sessionStorage: `wl` opens the login in a new tab.
const KEY = `bs-update-sites:${location.host.replace(/^www\./, '')}`

type Runner = (action: string) => void
let done: string[] | null = null // null = panel closed
let runner: Runner = () => {}
let host: HTMLElement | null = null
let root: ShadowRoot | null = null

function apply(value: unknown): void {
  const state = value as { done?: unknown } | undefined
  done = state && Array.isArray(state.done) ? state.done.filter(x => typeof x === 'string') : null
  render()
}

function store(next: string[] | null): void {
  apply(next ? { done: next } : undefined)
  const saved = next ? chrome.storage.local.set({ [KEY]: { done: next } }) : chrome.storage.local.remove(KEY)
  saved.catch(() => {})
}

// Sets / clears a step's mark; false when the panel is closed or the action isn't a step.
export function markUpdateStep(action: string, checked: boolean): boolean {
  if (!done || !STEPS.some(s => s.action === action)) return false
  store([...done.filter(a => a !== action), ...(checked ? [action] : [])])
  return true
}

export function toggleUpdateSites(): void {
  // Open: only hide / show on this page (a reload shows it again); × closes and clears the marks.
  if (host) host.style.display = host.style.display === 'none' ? '' : 'none'
  else store([])
}

// Alt+X: same as the × button (closes on every page of the host and clears the marks).
export function closeUpdateSites(): void {
  store(null)
}

export function initUpdateSites(run: Runner): void {
  if (window !== window.top) return
  runner = run
  void chrome.storage.local.get(KEY).then(res => apply(res[KEY]))
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) apply(changes[KEY].newValue)
  })
}

function render(): void {
  if (!done) {
    host?.remove()
    host = root = null
    return
  }
  if (!host || !root) {
    host = document.createElement('div')
    // Below the other overlays, so their dialogs (y / n, wp popup) cover it.
    host.style.cssText = 'all:initial;position:fixed;top:80px;right:20px;z-index:2147483640;'
    root = host.attachShadow({ mode: 'closed' })
    root.innerHTML = `
      <style>
        :host { color-scheme: dark; }
        * { box-sizing: border-box; }
        .panel { width:270px; max-height:calc(100vh - 100px); overflow-y:auto; padding:12px; border:1px solid #45475a; border-radius:12px;
          background:#1e1e2e; color:#cdd6f4; box-shadow:0 8px 32px #0009; font:13px/1.4 system-ui,sans-serif; user-select:none; }
        header { display:flex; align-items:center; gap:6px; padding:0 4px 8px; }
        h2 { flex:1; margin:0; font-size:14px; color:#cba6f7; }
        button { font:inherit; color:inherit; background:none; border:0; border-radius:6px; padding:4px 6px; cursor:pointer; }
        button:hover { background:#313244; }
        header button { color:#a6adc8; }
        .note { margin:0 4px 8px; padding:6px 8px; border:2px solid #ef4444; border-radius:6px; text-align:center; }
        .step { display:flex; align-items:center; }
        .mark { flex:none; width:30px; height:30px; display:grid; place-items:center; }
        .mark span { width:18px; height:18px; border:2px solid #6c7086; border-radius:50%; display:grid; place-items:center;
          font:700 12px/1 system-ui,sans-serif; color:#1e1e2e; }
        .run { flex:1; display:flex; gap:8px; text-align:left; }
        .name { flex:1; }
        kbd { font:12px monospace; color:#a6adc8; }
        .done .mark span { background:#22c55e; border-color:#22c55e; }
        .done .run { color:#22c55e; }
      </style>
      <section class="panel" aria-label="Update site">
        <header><h2></h2><button type="button" class="reset">Reset</button><button type="button" class="close" aria-label="Close">×</button></header>
        <p class="note"><b>Us</b> - open or toggle<br><b>Alt+X</b> / <b>×</b> - reset and close forever</p>
        <div class="steps"></div>
      </section>`
    // Keep focus on the page: a focused button would react to Enter / Space.
    root.addEventListener('mousedown', e => e.preventDefault())
    root.querySelector('.close')!.addEventListener('click', () => store(null))
    root.querySelector('.reset')!.addEventListener('click', () => store([]))
    const list = root.querySelector('.steps')!
    STEPS.forEach(({ hotkey, action, label }, i) => {
      const row = document.createElement('div')
      row.className = 'step'
      row.dataset.action = action
      row.innerHTML = `<button type="button" class="mark" title="Mark / unmark without running"><span></span></button>
        <button type="button" class="run"><span class="name">${i + 1}. ${label}</span><kbd>${hotkey}</kbd></button>`
      row.querySelector('.mark')!.addEventListener('click', () => markUpdateStep(action, !done?.includes(action)))
      row.querySelector('.run')!.addEventListener('click', () => runner(action))
      list.appendChild(row)
    })
    document.documentElement.appendChild(host)
  }
  const current = done
  let count = 0
  for (const row of Array.from(root.querySelectorAll<HTMLElement>('.step'))) {
    const checked = current.includes(row.dataset.action!)
    if (checked) count++
    row.classList.toggle('done', checked)
    row.querySelector('.mark span')!.textContent = checked ? '✓' : ''
  }
  root.querySelector('h2')!.textContent = `Update site ${count}/${STEPS.length}`
}
