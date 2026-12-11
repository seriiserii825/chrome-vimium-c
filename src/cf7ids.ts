import { writeText } from './clipboard'
import { showToast } from './toast'

let badges: HTMLElement[] = []

// Form id from an edit link of the Contact Form 7 list: admin.php?page=wpcf7&post=371&action=edit
function formId(link: HTMLAnchorElement): string | null {
  const params = new URL(link.href).searchParams
  const post = params.get('post') ?? ''
  return params.get('page') === 'wpcf7' && /^\d+$/.test(post) ? post : null
}

function makeBadge(id: string): HTMLElement {
  const badge = document.createElement('span')
  badge.className = 'bs-cf7-id'
  badge.textContent = `#${id}`
  badge.title = 'click to copy'
  badge.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation() })
  badge.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    writeText(id)
    showToast(id)
  })
  return badge
}

// `Sfi`: badge with the form id next to every form title in the Contact Form 7 list.
export function showCf7Ids(): void {
  if (isCf7IdsVisible()) { hideCf7Ids(); return }

  for (const link of Array.from(document.querySelectorAll<HTMLAnchorElement>('a.row-title[href*="page=wpcf7"]'))) {
    const id = formId(link)
    if (!id) continue
    const badge = makeBadge(id)
    link.after(badge)
    badges.push(badge)
  }
  showToast(badges.length ? `${badges.length} forms — Esc / q to close` : 'No Contact Form 7 forms list on this page', '')
}

export function hideCf7Ids(): void {
  for (const b of badges) b.remove()
  badges = []
}

export function isCf7IdsVisible(): boolean {
  return badges.length > 0
}
