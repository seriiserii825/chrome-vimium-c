import { showErrorToast, showToast } from './toast'
import { wpAdminUrl } from './wpphp'

// Easy Updates Manager → Plugins tab: for the plugins the user ticked by hand,
// set the bulk action to "Plugin updates off" (`wad`) / "on" (`wae`) and Apply.
// Nothing is ticked here. Off the EUM page it just navigates there.
const PAGE = 'index.php?page=mpsum-update-options&tab=plugins'

type Mode = 'block' | 'enable'
const MODES: Record<Mode, { action: string, label: string }> = {
  block: { action: 'disallow-update-selected', label: 'Plugin updates off' },
  enable: { action: 'allow-update-selected', label: 'Plugin updates on' },
}

function isEumPluginsPage(): boolean {
  const p = new URLSearchParams(location.search)
  return /\/wp-admin\/index\.php$/.test(location.pathname)
    && p.get('page') === 'mpsum-update-options' && p.get('tab') === 'plugins'
}

function run(mode: Mode): void {
  const m = MODES[mode]
  const ticked = document.querySelectorAll('input[type="checkbox"][name="checked[]"]:checked').length
  if (!ticked) { showToast('No plugins ticked', ''); return }

  const select = document.querySelector<HTMLSelectElement>('#bulk-action-selector-bottom')
    ?? document.querySelector<HTMLSelectElement>('select[name="action2"]')
  if (!select || !Array.from(select.options).some(o => o.value === m.action)) {
    showErrorToast(`Bulk action "${m.label}" not found`, '')
    return
  }
  // The top selector wins in WP bulk handling unless it's -1.
  const top = (select.form ?? document).querySelector<HTMLSelectElement>('select[name="action"]')
  if (top && top !== select) top.value = '-1'
  select.value = m.action
  select.dispatchEvent(new Event('change', { bubbles: true }))

  const apply = select.parentElement?.querySelector<HTMLElement>(
    'input[type="submit"], button[type="submit"], input[type="button"], button',
  ) ?? document.querySelector<HTMLElement>('#doaction2')
  if (!apply) { showErrorToast('Apply button not found', ''); return }

  showToast(`${m.label}: ${ticked} plugin(s)`, '')
  apply.click()
}

function start(mode: Mode): void {
  if (isEumPluginsPage()) { run(mode); return }
  location.href = wpAdminUrl(document, location.href, PAGE).href
}

export function blockWpLoginUpdates(): void { start('block') }
export function enableWpLoginUpdates(): void { start('enable') }
