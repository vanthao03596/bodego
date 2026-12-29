import type { CellValue } from '../../lib/read-xlsx'
import { shopRegion } from '../../lib/region'
import { writeXlsx } from '../../lib/xlsx'
import type { Cell } from '../../lib/xlsx'
import { hasValues, specLabel } from './api'
import type { FilledSheet, SheetRow, Spec } from './api'
import { t } from '../../lib/text'
import type { EveryLanguage } from '../../lib/text'

const headings = ['Mã sản phẩm', 'Sản phẩm // one', 'Danh mục // one'] as const

/** The most products in one file. The API has the same limit. */
const MAX_ROWS = 10_000

/** An Excel file with a row for each product and a column for each spec, with what there is now. */
export function makeSheet(rows: ReadonlyArray<SheetRow>, specs: ReadonlyArray<Spec>) {
  const cellOf = (row: SheetRow, { id, type }: Spec): Cell => {
    const spec = row.specs.find((one) => one.id === id)
    if (!spec) return null
    if (type === 'number') return spec.number
    if (type === 'boolean') return spec.yes ? t('Có') : t('Không')
    return hasValues(type) ? spec.values.map(({ name }) => name).join('; ') : spec.text
  }
  return writeXlsx(
    [...headings.map((heading) => t(heading)), ...specs.map(specLabel)],
    rows.map((row) => [row.id, row.title, row.category, ...specs.map((spec) => cellOf(row, spec))]),
    {
      plain: true,
      choices: [
        undefined,
        undefined,
        undefined,
        ...specs.map(({ type, values }) =>
          type === 'boolean' ? [t('Có'), t('Không')] : values.map(({ name }) => name),
        ),
      ],
    },
  )
}

const plain = (value: CellValue | undefined) =>
  value === null || value === undefined ? '' : String(value).normalize('NFC').trim()
const key = (text: string) => text.normalize('NFC').trim().replaceAll(/\s+/g, ' ').toLowerCase()

/** "1.200,5 g" as 1200.5, or "1,200.5 g" where numbers are written so. What's no number stays, and the API says so. */
function numberText(text: string, unit: string | null) {
  const amount = (unit && key(text).endsWith(key(unit)) ? text.slice(0, -unit.length) : text).trim()
  if (!/^\d[\d.,]*$/.test(amount)) return text
  const { group, decimalPoint } = shopRegion().numbers
  const [whole, ...decimals] = amount.split(decimalPoint)
  // Three digits after a separator are thousands, but "0.500" is half, whatever the country.
  const thousands = whole.split(group)
  const grouped = /^[1-9]\d{0,2}( \d{3})+$/.test(thousands.join(' '))
  return [grouped ? thousands.join('') : whole, ...decimals].join('.').replace(',', '.')
}

function cellText(value: CellValue | undefined, { type, unit }: Spec) {
  if (value === true) return t('Có')
  if (value === false) return t('Không')
  return type === 'number' && typeof value === 'string'
    ? numberText(plain(value), unit)
    : plain(value)
}

/** What was filled in, with the columns that no spec is called after. Throws what's wrong with it. */
export function readSheet(
  [first = [], ...rows]: ReadonlyArray<ReadonlyArray<CellValue>>,
  specs: ReadonlyArray<Spec>,
  written: EveryLanguage,
): FilledSheet & { unknown: Array<string> } {
  const names = first.map((value) => key(plain(value)))
  const [id, title, category] = headings.map((heading) =>
    names.findIndex((name) => written(heading).some((one) => key(one) === name)),
  )
  if (id < 0)
    throw new Error(
      t('File không có cột “{name}” ở dòng đầu. Hãy điền vào file mẫu.', { name: t(headings[0]) }),
    )

  const columns: Array<{ index: number; spec: Spec }> = []
  const unknown: Array<string> = []
  for (const [index, name] of names.entries()) {
    if (name === '' || [id, title, category].includes(index)) continue
    const spec = specs.find((one) => name === key(one.name) || name === key(specLabel(one)))
    if (!spec) unknown.push(plain(first[index]))
    else if (columns.some((column) => column.spec === spec))
      throw new Error(t('File có hai cột “{name}”. Hãy bỏ bớt một cột.', { name: spec.name }))
    else columns.push({ index, spec })
  }
  if (columns.length === 0) throw new Error(t('File không có cột nào trùng tên với một thông số.'))

  const filled = rows.flatMap((row, index) => {
    const number = plain(row[id])
    const cells = columns.map((column) => cellText(row[column.index], column.spec))
    if (number === '' && cells.every((cell) => cell === '')) return []
    return [
      {
        // After the headings, and counted from 1.
        line: index + 2,
        // No product has 0: the API says that there's none.
        productId: /^\d{1,15}$/.test(number) ? Number(number) : 0,
        title: title < 0 ? '' : plain(row[title]),
        cells,
      },
    ]
  })
  if (filled.length === 0) throw new Error(t('File không có dòng nào để đọc.'))
  if (filled.length > MAX_ROWS)
    throw new Error(t('File có hơn 10.000 dòng. Hãy chia thành nhiều file.'))
  return { specIds: columns.map(({ spec }) => spec.id), rows: filled, unknown }
}
