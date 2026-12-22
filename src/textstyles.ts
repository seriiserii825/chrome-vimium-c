import { writeText } from './clipboard'
import { parseColor } from './colorlist'
import type { StyledElement } from './colorlist'
import { startPick } from './colorpick'
import { showErrorToast, showToast } from './toast'

// Scf — pick mode (see colorpick.ts): a click copies the element's text styles as one block
// of CSS and shows the block in the tooltip.

function textCss(el: StyledElement): string {
  const cs = getComputedStyle(el)
  const lines = [`font-family: ${cs.fontFamily};`, `font-size: ${cs.fontSize};`]
  if (cs.fontWeight !== '400') lines.push(`font-weight: ${cs.fontWeight};`)
  if (cs.fontStyle !== 'normal') lines.push(`font-style: ${cs.fontStyle};`)
  if (cs.lineHeight !== 'normal') lines.push(`line-height: ${cs.lineHeight};`)
  if (cs.letterSpacing !== 'normal' && parseFloat(cs.letterSpacing) !== 0) lines.push(`letter-spacing: ${cs.letterSpacing};`)
  if (cs.textTransform !== 'none') lines.push(`text-transform: ${cs.textTransform};`)
  lines.push(`color: ${parseColor(cs.color)?.hex ?? cs.color};`)
  return lines.join('\n')
}

export function startTextStylePick(): void {
  startPick('Click a text to copy its styles · Esc to stop', (tooltip, el) => {
    const css = textCss(el)
    const block = document.createElement('pre')
    block.className = 'bs-colorpick-css'
    block.textContent = css
    tooltip.appendChild(block)
    writeText(css).then(() => showToast('Text styles copied', ''), () => showErrorToast('Could not copy text styles'))
  })
}
