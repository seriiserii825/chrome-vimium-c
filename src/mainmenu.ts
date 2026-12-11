const MENU_SELECTOR = '#js-main-menu, #main-menu, .js-main-menu, .main-menu'
const FILE_RE = /\.(pdf|docx?|xlsx?|zip|rar|jpe?g|png|gif|webp|avif|svg|mp4|mp3)$/i

const bareHost = (host: string) => host.replace(/^www\./, '')

// Unique same-site page URLs from the main menu (submenus included), in menu order.
export function getMainMenuUrls(): string[] {
  const urls = new Map<string, string>()
  for (const menu of Array.from(document.querySelectorAll(MENU_SELECTOR))) {
    const links = menu.matches('a[href]') ? [menu] : Array.from(menu.querySelectorAll('a[href]'))
    for (const link of links) {
      if (link.getAttribute('href')!.trim().startsWith('#')) continue
      const url = URL.parse((link as HTMLAnchorElement).href)
      if (!url || !/^https?:$/.test(url.protocol)) continue
      if (bareHost(url.host) !== bareHost(location.host)) continue
      if (FILE_RE.test(url.pathname) || /\/wp-(admin|login)|action=logout|customer-logout/.test(url.href)) continue
      url.hash = ''
      const key = bareHost(url.host) + url.pathname.replace(/\/$/, '') + url.search
      if (!urls.has(key)) urls.set(key, url.href)
    }
  }
  return [...urls.values()]
}
