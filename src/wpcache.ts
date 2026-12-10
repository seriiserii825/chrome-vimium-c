import { wpAdminUrl } from './wpphp'

// `wch`: which caches sit between the visitor and the page (Cloudflare, WP plugin or
// hosting, browser), and what to purge after a change. The page is requested twice as a
// logged-out visitor: the first request fills the cache, the second shows whether it was used.

type Level = 'on' | 'warn' | 'off'
type Section = { title: string; level: Level; badge: string; lines: string[] }
type Probe = { status: number; url: string; headers: Headers; body: string }

const CF_CACHED = new Set(['HIT', 'STALE', 'UPDATING', 'REVALIDATED'])
const CF_STORABLE = new Set(['MISS', 'EXPIRED'])

// Page caches that leave a trace in the HTML (usually a comment at the end) or in a header.
// `hostHeader`: the plugin only drives the hosting cache that sends this header. The hosting
// sends it without the plugin too, so it doesn't prove that the plugin is installed.
const PLUGINS: { name: string; slugs: string[]; html?: RegExp; header?: string; hostHeader?: string }[] = [
  { name: 'WP Rocket', slugs: ['wp-rocket'], html: /<!--[^>]*(?:like a Rocket|optimized by WP Rocket)[^>]*-->/i, header: 'x-rocket-nginx-serving-static' },
  { name: 'LiteSpeed Cache', slugs: ['litespeed-cache'], html: /<!--[^>]*Page (?:generated|cached|supported) by LiteSpeed Cache[^>]*-->/i, header: 'x-litespeed-cache' },
  { name: 'W3 Total Cache', slugs: ['w3-total-cache'], html: /<!--[^>]*(?:optimized by W3 Total Cache|Served from:)[^>]*-->/i },
  { name: 'WP Super Cache', slugs: ['wp-super-cache'], html: /<!--[^>]*(?:WP-Super-Cache|super cache)[^>]*-->/i, header: 'wp-super-cache' },
  { name: 'WP Fastest Cache', slugs: ['wp-fastest-cache'], html: /<!--[^>]*WP Fastest Cache[^>]*-->/i },
  { name: 'Cache Enabler', slugs: ['cache-enabler'], html: /<!--[^>]*Cache Enabler[^>]*-->/i },
  { name: 'Hummingbird', slugs: ['hummingbird-performance', 'wp-hummingbird'], html: /<!--[^>]*Hummingbird[^>]*-->/i, header: 'hummingbird-cache' },
  { name: 'Breeze', slugs: ['breeze'], html: /<!--[^>]*Breeze[^>]*-->/i },
  { name: 'FlyingPress', slugs: ['flying-press'], html: /<!--[^>]*FlyingPress[^>]*-->/i, header: 'x-flying-press-cache' },
  { name: 'NitroPack', slugs: ['nitropack'], header: 'x-nitro-cache' },
  { name: 'Super Page Cache', slugs: ['wp-cloudflare-page-cache'], header: 'x-wp-cf-super-cache' },
  { name: 'Speed Optimizer (SiteGround)', slugs: ['sg-cachepress'] },
  { name: 'Aruba HiSpeed Cache', slugs: ['aruba-hispeed-cache'], hostHeader: 'x-aruba-cache' },
]

const HOST_HEADERS = ['x-proxy-cache', 'x-fastcgi-cache', 'x-kinsta-cache', 'x-nginx-cache', 'x-cache-status', 'x-cache', 'x-varnish-cache', 'x-qc-cache', 'x-aruba-cache']

let dismiss: (() => void) | null = null
let refresh: (() => void) | null = null

export function isWpCacheVisible(): boolean {
  return dismiss !== null
}

export function hideWpCache(): void {
  dismiss?.()
}

export function refreshWpCache(): void {
  refresh?.()
}

// The current page, or the home page when this is wp-admin / the login form.
function targetUrl(): URL {
  const url = new URL(location.href)
  if (/\/wp-admin(\/|$)|\/wp-login\.php$/.test(url.pathname)) {
    const base = url.pathname.replace(/\/(?:wp-admin(?:\/.*)?|wp-login\.php)$/, '/')
    return new URL(base, url.origin)
  }
  url.hash = ''
  return url
}

async function probe(url: string, signal: AbortSignal): Promise<Probe> {
  // Not 'no-store': it sends "Pragma: no-cache", which makes some hosting caches (Aruba)
  // answer BYPASS. 'no-cache' only asks to revalidate ("Cache-Control: max-age=0").
  const res = await fetch(url, { credentials: 'omit', cache: 'no-cache', signal })
  return { status: res.status, url: res.url || url, headers: res.headers, body: await res.text() }
}

const cfStatus = (p: Probe | null): string => p?.headers.get('cf-cache-status')?.toUpperCase() ?? ''

// First same-origin CSS / JS / image of the page, theme and plugin files preferred.
function findAsset(html: string, base: string): string | null {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const urls: string[] = []
  for (const el of Array.from(doc.querySelectorAll('link[rel~="stylesheet"][href], script[src], img[src]'))) {
    try {
      const url = new URL(el.getAttribute('href') ?? el.getAttribute('src') ?? '', base)
      if (url.origin === new URL(base).origin) urls.push(url.href)
    } catch { /* invalid URL */ }
  }
  return urls.find(u => u.includes('/wp-content/')) ?? urls[0] ?? null
}

// Seconds the browser may reuse the response without asking the server; 0 = always asks.
function browserTtl(headers: Headers): number {
  const cc = headers.get('cache-control')?.toLowerCase() ?? ''
  if (/no-store|no-cache/.test(cc)) return 0
  const maxAge = cc.match(/max-age=(\d+)/)
  if (maxAge) return Math.max(0, Number(maxAge[1]) - (Number(headers.get('age')) || 0))
  const expires = Date.parse(headers.get('expires') ?? '')
  return Number.isNaN(expires) ? 0 : Math.max(0, Math.round((expires - Date.now()) / 1000))
}

function duration(s: number): string {
  const units: [number, string][] = [[86400, 'day'], [3600, 'hour'], [60, 'minute']]
  for (const [size, name] of units) {
    const n = Math.round(s / size)
    if (s >= size) return `${n} ${name}${n === 1 ? '' : 's'}`
  }
  return `${s} s`
}

// Active cache plugins from plugins.php; null when not logged in as admin.
async function activePlugins(signal: AbortSignal): Promise<string[] | null> {
  try {
    const res = await fetch(wpAdminUrl(document, location.href, 'plugins.php').href, { credentials: 'same-origin', cache: 'no-store', signal })
    if (!res.ok || !new URL(res.url).pathname.endsWith('/wp-admin/plugins.php')) return null
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
    const rows = doc.querySelectorAll('tr[data-plugin]')
    if (!rows.length) return null
    const slugs = Array.from(rows).filter(r => r.classList.contains('active')).map(r => r.getAttribute('data-plugin')!.split('/')[0])
    return PLUGINS.filter(p => p.slugs.some(s => slugs.includes(s))).map(p => p.name)
  } catch {
    return null
  }
}

function cloudflareSection(first: Probe, second: Probe, asset: Probe | null): Section & { page: boolean; files: boolean } {
  const title = 'Cloudflare cache'
  const h = second.headers
  if (!h.has('cf-ray') && h.get('server')?.toLowerCase() !== 'cloudflare') {
    return { title, level: 'off', badge: 'NOT USED', lines: ['The site is not behind Cloudflare.'], page: false, files: false }
  }
  const s1 = cfStatus(first)
  const s2 = cfStatus(second)
  const page = CF_CACHED.has(s2)
  const fileStatus = cfStatus(asset)
  const files = CF_CACHED.has(fileStatus)
  const age = h.get('age')
  const lines = [
    `Page: ${s1 || 'no status'} → ${s2 || 'no status'}${page && age ? ` (cached ${duration(Number(age))} ago)` : ''}`,
  ]
  if (asset) lines.push(`CSS/JS/images: ${fileStatus || 'no status'}`)
  if (s2 === 'DYNAMIC') lines.push('Page caching is not turned on: needs a Cache Rule or APO.')
  else if (s2 === 'BYPASS') lines.push('Page caching is skipped by a rule, a cookie or the Cache-Control header.')
  else if (CF_STORABLE.has(s2)) lines.push('The page can be cached but was not stored yet. Press r to check again.')
  if (asset && !files && !CF_STORABLE.has(fileStatus)) lines.push('Files are not cached either: check Development Mode and Cache Rules.')
  const level: Level = page ? 'on' : 'warn'
  return { title, level, badge: page ? 'PAGE CACHED' : files ? 'FILES ONLY' : 'NOT CACHING', lines, page, files }
}

function pluginSection(first: Probe, second: Probe, active: string[] | null, cfPage: boolean): Section & { names: string[]; host: boolean } {
  const title = 'WP plugin / hosting cache'
  const lines: string[] = []
  const names: string[] = []
  // Hosting caches purged from a plugin: no separate step in the hosting panel.
  const pluginManaged = new Set<string>()
  let served = false
  for (const plugin of PLUGINS) {
    const header = plugin.header ? second.headers.get(plugin.header) : null
    const mark = plugin.html ? second.body.match(plugin.html)?.[0] : undefined
    if (header === null && !mark) continue
    names.push(plugin.name)
    // Same comment with the same timestamp in both responses = one stored copy.
    const same = !!mark && /\d{4,}|\d:\d\d/.test(mark) && first.body.includes(mark)
    const hit = /hit|served/i.test(header ?? '') || same
    if (hit) served = true
    lines.push(`${plugin.name}: ${hit ? 'page served from cache' : header ? header : 'found in the page'}`)
  }
  for (const name of active ?? []) {
    if (names.includes(name)) continue
    names.push(name)
    const hostHeader = PLUGINS.find(p => p.name === name)?.hostHeader
    if (hostHeader && second.headers.has(hostHeader)) {
      pluginManaged.add(hostHeader)
      lines.push(`${name}: active, controls the hosting cache`)
      continue
    }
    lines.push(`${name}: active, but no trace in the page (off, or hides its comment)`)
  }
  let host = false
  for (const header of HOST_HEADERS) {
    const value = second.headers.get(header)
    if (value === null) continue
    if (!pluginManaged.has(header)) host = true
    if (/hit/i.test(value)) served = true
    lines.push(`Hosting: ${header}: ${value}`)
  }
  if (cfPage && (names.length || host)) lines.push('Cloudflare answered, so this is from its stored copy.')
  if (!names.length && !host) {
    lines.push('No cache plugin or hosting cache found.')
    return { title, level: 'off', badge: 'NOT FOUND', lines, names, host }
  }
  return { title, level: served ? 'on' : 'warn', badge: served ? 'PAGE CACHED' : 'FOUND', lines, names, host }
}

function browserSection(page: Probe, asset: Probe | null, isCurrentPage: boolean): Section & { page: boolean; files: boolean } {
  const pageTtl = browserTtl(page.headers)
  const fileTtl = asset ? browserTtl(asset.headers) : 0
  const lines = [pageTtl ? `Page: kept for ${duration(pageTtl)}` : 'Page: the browser asks the server every time']
  if (asset) lines.push(fileTtl ? `CSS/JS/images: kept for ${duration(fileTtl)}` : 'CSS/JS/images: no fixed time')
  let loaded = false
  if (isCurrentPage) {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    loaded = !!nav && nav.transferSize === 0 && nav.decodedBodySize > 0
    // Only same-origin files: others report a size of 0 without Timing-Allow-Origin.
    const files = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter(r => r.name.startsWith(location.origin) && ['link', 'script', 'img', 'css'].includes(r.initiatorType) && r.decodedBodySize > 0)
    const cached = files.filter(r => r.transferSize === 0).length
    lines.push(`This tab: page from ${loaded ? 'browser cache' : 'the network'}, ${cached} of ${files.length} files from browser cache`)
  }
  if (navigator.serviceWorker?.controller) lines.push('A service worker is active and may serve its own copies.')
  const pageCached = loaded || pageTtl > 0
  return {
    title: 'Browser cache', lines, page: pageCached, files: fileTtl > 0,
    level: pageCached ? 'on' : fileTtl ? 'warn' : 'off',
    badge: pageCached ? 'PAGE CACHED' : fileTtl ? 'FILES ONLY' : 'NOT CACHED',
  }
}

// Inner caches first: an outer one purged too early stores the old copy again.
function todo(cf: { page: boolean; files: boolean }, wp: { names: string[]; host: boolean }, br: { page: boolean; files: boolean }): string[] {
  const steps: string[] = []
  if (wp.names.length) steps.push(`Purge ${wp.names.join(', ')} in wp-admin`)
  if (wp.host) steps.push('Purge the hosting cache in the hosting panel')
  if (cf.page) steps.push('Cloudflare → Caching → Configuration → Purge Everything')
  else if (cf.files) steps.push('If CSS/JS/images changed: purge Cloudflare')
  if (br.page || br.files) steps.push('Press Ctrl+Shift+R')
  if (br.files) steps.push('For visitors, if CSS/JS changed: raise its ?ver= number')
  return steps.length ? steps : ['Nothing to purge: reload the page']
}

export function showWpCache(): void {
  if (dismiss) return
  const target = targetUrl()
  const previousFocus = document.activeElement
  const host = document.createElement('div')
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;'
  const root = host.attachShadow({ mode: 'closed' })
  root.innerHTML = `
    <style>
      :host { color-scheme: dark; }
      * { box-sizing: border-box; }
      .backdrop { position:fixed; inset:0; display:grid; place-items:center; padding:20px; background:#0008; }
      .panel { width:560px; max-width:100%; max-height:90vh; overflow-y:auto; padding:24px; border:1px solid #45475a; border-radius:16px;
        background:#1e1e2e; color:#cdd6f4; box-shadow:0 16px 64px #0008; font:14px/1.5 system-ui,sans-serif; }
      header { display:flex; align-items:center; justify-content:space-between; gap:16px; }
      h2 { margin:0; font-size:16px; color:#cba6f7; }
      h3 { margin:0; font-size:14px; }
      button { font:inherit; color:inherit; background:#313244; border:0; border-radius:6px; padding:4px 10px; cursor:pointer; }
      button:focus-visible { outline:2px solid #cba6f7; outline-offset:2px; }
      .site, .note, small { color:#a6adc8; overflow-wrap:anywhere; }
      .site { margin:8px 0 16px; }
      .note { font-size:12px; }
      .section { padding:12px 0; border-top:1px solid #313244; }
      .head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:4px; }
      .badge { font:700 11px monospace; padding:2px 8px; border-radius:4px; color:#1e1e2e; white-space:nowrap; }
      .on { background:#a6e3a1; } .warn { background:#f9e2af; } .off { background:#6c7086; color:#fff; }
      .line { font-size:13px; color:#bac2de; overflow-wrap:anywhere; }
      .todo h3 { color:#89b4fa; }
      ol { margin:6px 0 0; padding-left:20px; }
      .error { color:#f38ba8; }
      footer { display:flex; align-items:center; justify-content:space-between; margin-top:12px; }
    </style>
    <div class="backdrop">
      <section class="panel" role="dialog" aria-modal="true" aria-labelledby="title">
        <header><h2 id="title">Cache check</h2><button type="button" class="close" aria-label="Close">×</button></header>
        <div class="site"></div>
        <div class="result" role="status" aria-live="polite"></div>
        <footer><button type="button" class="again">Check again (r)</button><small>Esc / q to close</small></footer>
      </section>
    </div>`
  const result = root.querySelector<HTMLDivElement>('.result')!
  const close = root.querySelector<HTMLButtonElement>('.close')!
  root.querySelector('.site')!.textContent = target.href

  let controller: AbortController | null = null
  dismiss = () => {
    dismiss = null
    refresh = null
    controller?.abort()
    host.remove()
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
  }

  const div = (className: string, text = ''): HTMLDivElement => {
    const el = document.createElement('div')
    el.className = className
    el.textContent = text
    return el
  }
  const heading = (text: string): HTMLHeadingElement => {
    const el = document.createElement('h3')
    el.textContent = text
    return el
  }

  const check = async (): Promise<void> => {
    controller?.abort()
    const current = new AbortController()
    controller = current
    const signal = AbortSignal.any([current.signal, AbortSignal.timeout(30000)])
    result.className = 'result'
    result.textContent = 'Checking: requesting the page twice…'
    try {
      const first = await probe(target.href, signal)
      const isWp = /\/wp-(?:content|includes|json)\//.test(first.body) || /\/wp-admin\//.test(location.pathname)
      const assetUrl = findAsset(first.body, first.url)
      // The plugin list needs an admin login; the file is requested twice, like the page.
      const pluginsPromise = isWp ? activePlugins(signal) : Promise.resolve(null)
      const assetPromise = (async (): Promise<Probe | null> => {
        if (!assetUrl) return null
        try {
          await probe(assetUrl, signal)
          await new Promise(resolve => setTimeout(resolve, 1000))
          return await probe(assetUrl, signal)
        } catch { return null }
      })()
      await new Promise(resolve => setTimeout(resolve, 1200))
      const [second, active, asset] = await Promise.all([probe(target.href, signal), pluginsPromise, assetPromise])
      if (current.signal.aborted) return

      const cf = cloudflareSection(first, second, asset)
      const wp = pluginSection(first, second, active, cf.page)
      const br = browserSection(second, asset, target.href === location.href.split('#')[0])

      const nodes: HTMLElement[] = []
      if (second.status !== 200) nodes.push(div('error', `The page answered HTTP ${second.status}, so the results may be wrong.`))
      for (const s of [cf, wp, br]) {
        const section = div('section')
        const head = div('head')
        const badge = div(`badge ${s.level}`, s.badge)
        head.append(heading(s.title), badge)
        section.append(head, ...s.lines.map(line => div('line', line)))
        nodes.push(section)
      }
      const steps = div('section todo')
      const list = document.createElement('ol')
      for (const step of todo(cf, wp, br)) {
        const li = document.createElement('li')
        li.textContent = step
        list.appendChild(li)
      }
      steps.append(heading('If you still see the old version'), list)
      nodes.push(steps)
      const notes = ['Checked as a logged-out visitor.']
      if (document.querySelector('#wpadminbar')) notes.push('You are logged in, so your own pages usually skip these caches.')
      if (isWp && active === null) notes.push('Log in to wp-admin to also check the list of active plugins.')
      if (!isWp) notes.push('This does not look like a WordPress site.')
      nodes.push(div('note', notes.join(' ')))
      result.replaceChildren(...nodes)
    } catch (error) {
      if (current.signal.aborted) return
      result.classList.add('error')
      result.textContent = error instanceof DOMException && error.name === 'TimeoutError'
        ? 'The request timed out. Press r to try again.'
        : `Could not load the page (${error instanceof Error ? error.message : 'unknown error'}).`
    }
  }

  refresh = () => { void check() }
  close.addEventListener('click', hideWpCache)
  root.querySelector('.again')!.addEventListener('click', () => refreshWpCache())
  root.querySelector('.backdrop')!.addEventListener('click', event => {
    if (event.target === event.currentTarget) hideWpCache()
  })
  document.documentElement.appendChild(host)
  close.focus()
  void check()
}
