import { wpAdminUrl } from './wpphp'
import { installWpZipPlugin, ATF_EMAIL_ZIP } from './wpinstallzip'

// `wsm`: popup with the mail plugins of the site: ATF Central Email Gateway (mu-plugin),
// FluentSMTP, WP SMTP and WP Mail SMTP (free / Pro). Without the ATF gateway, `i` installs it (`wai`).
type Found = { name: string; state: 'active' | 'inactive' | 'missing'; version: string | null }

const CHECKS: { name: string; page: 'mustuse' | 'all'; selector: string }[] = [
  { name: 'ATF Email (mu-plugin)', page: 'mustuse', selector: 'tr[data-slug="atf-central-email-gateway"], tr[data-plugin="atf-email-gateway.php"]' },
  { name: 'FluentSMTP', page: 'all', selector: 'tr[data-slug="fluent-smtp"], tr[data-plugin^="fluent-smtp/"]' },
  { name: 'WP SMTP', page: 'all', selector: 'tr[data-slug="wp-smtp"], tr[data-plugin^="wp-smtp/"]' },
  // Free (`wp-mail-smtp`) and Pro (`wp-mail-smtp-pro`): the row title tells which one.
  { name: 'WP Mail SMTP', page: 'all', selector: 'tr[data-slug="wp-mail-smtp"], tr[data-slug="wp-mail-smtp-pro"], tr[data-plugin^="wp-mail-smtp/"], tr[data-plugin^="wp-mail-smtp-pro/"]' },
]

let dismiss: (() => void) | null = null
let install: (() => void) | null = null

export function isWpSmtpVisible(): boolean {
  return dismiss !== null
}

export function hideWpSmtp(): void {
  dismiss?.()
}

// `i` in the popup: only when the ATF gateway is missing.
export function installFromWpSmtp(): void {
  install?.()
}

async function pluginsPage(status: string, signal: AbortSignal): Promise<Document> {
  const url = wpAdminUrl(document, location.href, `plugins.php?plugin_status=${status}`)
  const res = await fetch(url.href, { credentials: 'include', cache: 'no-store', signal })
  if (!res.ok) throw new Error(`plugins.php: HTTP ${res.status}`)
  if (!new URL(res.url).pathname.endsWith('/wp-admin/plugins.php')) throw new Error('Sign in to WordPress on this site, then run wsm again.')
  return new DOMParser().parseFromString(await res.text(), 'text/html')
}

function find(doc: Document, name: string, selector: string): Found {
  const row = doc.querySelector(selector)
  if (!row) return { name, state: 'missing', version: null }
  const version = row.querySelector('.plugin-version-author-uri')?.textContent?.match(/\d+(?:\.\d+)+/)?.[0] ?? null
  if (name === 'WP Mail SMTP' && row.getAttribute('data-plugin')?.startsWith('wp-mail-smtp-pro/')) name = 'WP Mail SMTP Pro'
  return { name, state: row.classList.contains('active') ? 'active' : 'inactive', version }
}

export function showWpSmtp(): void {
  if (dismiss) return
  const controller = new AbortController()
  const host = document.createElement('div')
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;'
  const root = host.attachShadow({ mode: 'closed' })
  root.innerHTML = `
    <style>
      :host { color-scheme: dark; }
      * { box-sizing: border-box; }
      .backdrop { position:fixed; inset:0; display:grid; place-items:center; padding:20px; background:#0008; }
      .panel { width:440px; max-width:100%; padding:24px; border:1px solid #45475a; border-radius:16px;
        background:#1e1e2e; color:#cdd6f4; box-shadow:0 16px 64px #0008; font:14px/1.5 system-ui,sans-serif; }
      header { display:flex; align-items:center; justify-content:space-between; gap:16px; }
      h2 { margin:0; font-size:16px; color:#cba6f7; }
      button { font:inherit; color:inherit; background:#313244; border:0; border-radius:6px; padding:4px 10px; cursor:pointer; }
      .site { margin-top:8px; color:#a6adc8; overflow-wrap:anywhere; }
      .result { margin:20px 0; display:grid; gap:10px; }
      .row { display:flex; justify-content:space-between; gap:12px; padding:8px 12px; border-radius:8px; background:#313244; }
      .row b { font-weight:600; }
      .active { color:#a6e3a1; }
      .inactive { color:#f9e2af; }
      .missing { color:#f38ba8; }
      .error { color:#f38ba8; }
      .install { margin-top:6px; padding:8px 12px; background:#a6e3a1; color:#1e1e2e; font-weight:600; }
      footer { display:flex; justify-content:space-between; gap:16px; }
      a { color:#89b4fa; }
      small { color:#a6adc8; }
    </style>
    <div class="backdrop">
      <section class="panel" role="dialog" aria-modal="true" aria-labelledby="title">
        <header><h2 id="title">SMTP / email plugins</h2><button type="button" class="close" aria-label="Close">×</button></header>
        <div class="site"></div>
        <div class="result" role="status" aria-live="polite">Checking plugins…</div>
        <footer><a target="_blank" rel="noopener noreferrer">Open mu-plugins ↗</a><small>Esc / q to close</small></footer>
      </section>
    </div>`
  const result = root.querySelector<HTMLDivElement>('.result')!
  root.querySelector('.site')!.textContent = location.host
  root.querySelector('a')!.href = wpAdminUrl(document, location.href, 'plugins.php?plugin_status=mustuse').href
  dismiss = () => {
    dismiss = install = null
    controller.abort()
    host.remove()
  }
  root.querySelector('.close')!.addEventListener('click', hideWpSmtp)
  root.querySelector('.backdrop')!.addEventListener('click', e => { if (e.target === e.currentTarget) hideWpSmtp() })
  // Keep focus on the page: content.ts handles Escape / q / i.
  root.addEventListener('mousedown', e => { if ((e.target as HTMLElement).tagName !== 'A') e.preventDefault() })
  document.documentElement.appendChild(host)

  void (async () => {
    try {
      const [mu, all] = await Promise.all([pluginsPage('mustuse', controller.signal), pluginsPage('all', controller.signal)])
      const found = CHECKS.map(c => find(c.page === 'mustuse' ? mu : all, c.name, c.selector))
      if (!host.isConnected) return
      result.replaceChildren(...found.map(f => {
        const row = document.createElement('div')
        row.className = 'row'
        const name = document.createElement('b')
        name.textContent = f.name
        const state = document.createElement('span')
        state.className = f.state
        state.textContent = f.state === 'missing' ? '✗ not installed'
          : `${f.state === 'active' ? '✓ active' : '● inactive'}${f.version ? ` · ${f.version}` : ''}`
        row.append(name, state)
        return row
      }))
      const atf = found[0]
      if (atf.state === 'missing') {
        install = () => { hideWpSmtp(); installWpZipPlugin(ATF_EMAIL_ZIP) }
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'install'
        btn.textContent = 'i — install ATF Email (wai)'
        btn.addEventListener('click', () => install?.())
        result.append(btn)
      }
      const message = found.map(f => `${f.name}: ${f.state === 'missing' ? 'no' : f.state}`).join(' · ')
      chrome.runtime.sendMessage({ type: 'notify', message, payload: { title: `SMTP · ${location.host}` } }).catch(() => {})
    } catch (error) {
      if (!host.isConnected) return
      result.classList.add('error')
      result.textContent = error instanceof Error && !(error instanceof TypeError) ? error.message : 'Could not load plugins.php.'
    }
  })()
}
