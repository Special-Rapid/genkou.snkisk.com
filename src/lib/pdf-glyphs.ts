// html2canvas paints text with horizontal fillText even inside vertical-rl.
// Adapt the exported copy without changing the preview or the print layout.
export function positionPdfGlyphs(document: Document, paper: HTMLElement) {
  if (!paper.classList.contains('direction-vertical')) return
  for (const cell of paper.querySelectorAll<HTMLElement>('.manuscript-cell')) {
    if (cell.childElementCount) continue
    const character = cell.textContent
    if (!character) continue
    const glyph = document.createElement('span')
    glyph.className = 'oriented-character'
    if ('、。'.includes(character)) {
      glyph.style.position = 'relative'
      glyph.style.left = '0.57em'
      glyph.style.top = '-0.62em'
    } else if ('「」『』（）［］｛｝〈〉《》【】〔〕…‥ー―—〜～'.includes(character)) {
      // Correct the canvas baseline in the rotated cell, relative to its font size.
      glyph.style.transform = 'translate(0.1em, 0.075em) rotate(90deg)'
    }
    glyph.textContent = character
    cell.replaceChildren(glyph)
  }
}
