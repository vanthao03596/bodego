import { strFromU8, unzipSync } from 'fflate'
import { t } from './text'

/** What's in a cell. A day is text as it's written here: 28/12/2026. */
export type CellValue = string | number | boolean | null

const parse = (text: string) => new DOMParser().parseFromString(text, 'application/xml')
/** Some programs put a prefix before the names, so these go by the name alone. */
const all = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS('*', name)]

/** The text of a cell, in one piece or several. Leaves out how Japanese is pronounced. */
const textOf = (node: Element) =>
  all(node, 't')
    .filter((part) => (part.parentNode as Element).localName !== 'rPh')
    .map((part) => part.textContent)
    .join('')

/** "C7" is 2. */
const columnOf = (place: string) =>
  Array.from(place.replace(/\d+$/, ''), (letter) => letter.charCodeAt(0) - 64).reduce(
    (sum, number) => sum * 26 + number,
    0,
  ) - 1

/** The styles that show a number as a day: Excel's own ones, and those with a "d" or "y" in them. */
function dayStyles(styles: Document | null) {
  if (!styles) return new Set<number>()
  const formats = new Map(
    all(styles, 'numFmt').map((format) => [
      Number(format.getAttribute('numFmtId')),
      (format.getAttribute('formatCode') ?? '').replaceAll(/"[^"]*"|\\.|\[[^\]]*\]/g, ''),
    ]),
  )
  const isDay = (id: number) =>
    (id >= 14 && id <= 17) || id === 22 || /[dy]/i.test(formats.get(id) ?? '')
  const looks = all(styles, 'cellXfs').at(0)
  return new Set(
    looks
      ? all(looks, 'xf').flatMap((look, index) =>
          isDay(Number(look.getAttribute('numFmtId'))) ? [index] : [],
        )
      : [],
  )
}

const dayText = (days: number) =>
  new Date(Math.round((days - 25_569) * 86_400_000)).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
  })

/** Where a link from `xl/workbook.xml` leads. */
const pathOf = (target: string) => (target.startsWith('/') ? target.slice(1) : `xl/${target}`)

/** The rows of the first sheet. An empty row is an empty list, so a row's index says its line. */
export function readXlsx(data: Uint8Array): Array<Array<CellValue>> {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(data, {
      filter: ({ name }) => name.endsWith('.xml') || name.endsWith('.rels'),
    })
  } catch {
    throw new Error(
      t('Không đọc được file này. Hãy lưu lại từ Excel hoặc Google Sheets dạng .xlsx.'),
    )
  }
  const open = (path: string) => (path in files ? parse(strFromU8(files[path])) : null)
  const book = open('xl/workbook.xml')
  const links = open('xl/_rels/workbook.xml.rels')
  const first = book && all(book, 'sheet').at(0)
  const link = [...(first?.attributes ?? [])].find(
    ({ localName, prefix }) => localName === 'id' && prefix !== null,
  )?.value
  const target =
    links &&
    all(links, 'Relationship')
      .find((one) => one.getAttribute('Id') === link)
      ?.getAttribute('Target')
  const sheet = target ? open(pathOf(target)) : null
  if (!sheet) throw new Error(t('Không đọc được file này. Hãy lưu lại dạng .xlsx rồi thử lại.'))

  const shared = open('xl/sharedStrings.xml')
  const texts = shared ? all(shared, 'si').map(textOf) : []
  const days = dayStyles(open('xl/styles.xml'))
  const valueOf = (cell: Element): CellValue => {
    const type = cell.getAttribute('t')
    if (type === 'inlineStr') return textOf(cell)
    const value = all(cell, 'v').at(0)?.textContent
    if (value === undefined || value === '') return null
    if (type === 's') return texts[Number(value)] ?? null
    if (type === 'b') return value === '1'
    // The result of a formula, or "#N/A".
    if (type === 'str' || type === 'e' || type === 'd') return value
    const number = Number(value)
    return days.has(Number(cell.getAttribute('s') ?? 0)) ? dayText(number) : number
  }

  const rows: Array<Array<CellValue>> = []
  for (const row of all(sheet, 'row')) {
    // Both numbers may be left out when nothing is skipped.
    const line = Number(row.getAttribute('r') ?? rows.length + 1)
    while (rows.length < line - 1) rows.push([])
    const cells: Array<CellValue> = []
    for (const cell of all(row, 'c')) {
      const place = cell.getAttribute('r')
      const column = place ? columnOf(place) : cells.length
      while (cells.length < column) cells.push(null)
      cells[column] = valueOf(cell)
    }
    rows[line - 1] = cells
  }
  return rows
}
