/** Texts from elsewhere have more levels of headings. The largest one is the title of the page here. */
const withOurHeadings = (html: string) =>
  html.replaceAll(/<(\/?)h1\b/gi, '<$1h2').replaceAll(/<(\/?)h[4-6]\b/gi, '<$1h3')

/** Google Docs writes an empty line between two paragraphs, which already stand apart here. */
const withoutEmptyLines = (html: string) =>
  html.replaceAll(/(<\/(?:p|h[1-6]|ul|ol|div|table)>)\s*(?:<br\b[^>]*>\s*)+/gi, '$1')

/** Word writes a list as paragraphs that begin with their mark: "·" or "1.". */
function fromWord(html: string) {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  for (const line of body.querySelectorAll('p')) {
    if (!line.textContent.trim() && !line.querySelector('img')) line.remove()
  }
  /** The lists that are open, the outer one first. */
  let open: Array<HTMLElement> = []
  let before: Element | null = null
  for (const line of body.querySelectorAll('p[style*="mso-list:"]')) {
    const [, level] = /mso-list:[^;]*\blevel(\d)/i.exec(line.getAttribute('style') ?? '') ?? []
    if (!level) continue
    if (line.previousElementSibling !== before || !before) open = []
    const mark = line.querySelector('[style*="mso-list:Ignore" i]')
    const kind = /^\s*[\da-z]+[.)]/i.test(mark?.textContent ?? '') ? 'ol' : 'ul'
    mark?.remove()
    open.length = Math.min(open.length, Number(level))
    if (open.length > 0 && open.length === Number(level) && open.at(-1)?.localName !== kind) {
      open.pop()
    }
    if (open.length < Number(level)) {
      const list = document.createElement(kind)
      const parent = open.at(-1)?.lastElementChild
      if (parent) parent.append(list)
      else line.before(list)
      open.push(list)
    }
    const item = document.createElement('li')
    open.at(-1)?.append(item)
    item.append(line)
    before = open[0]
  }
  return body.innerHTML
}

/** A cell has paragraphs and lists here. A heading or a table in it would tear its table apart. */
function withPlainCells(html: string) {
  if (!/<table\b/i.test(html)) return html
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  for (const inner of body.querySelectorAll<HTMLTableElement>('table table')) {
    inner.replaceWith(
      ...[...inner.rows].map((row) => {
        const line = document.createElement('p')
        line.textContent = [...row.cells].map((cell) => cell.textContent.trim()).join(' ')
        return line
      }),
    )
  }
  for (const heading of body.querySelectorAll('td :is(h2, h3), th :is(h2, h3)')) {
    const line = document.createElement('p')
    line.appendChild(document.createElement('strong')).append(...heading.childNodes)
    heading.replaceWith(line)
  }
  return body.innerHTML
}

/** What someone copied in another program, the way this editor writes it. */
export function tidy(html: string) {
  const ours = withPlainCells(withoutEmptyLines(withOurHeadings(html)))
  return /\bmso-|class="?Mso/i.test(ours) ? fromWord(ours) : ours
}
