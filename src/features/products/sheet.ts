import { wholeDigits } from '../../lib/format'
import { amountCell, moneyAmount, moneyDigits, moneyText, parseMoney } from '../../lib/money'
import type { CellValue } from '../../lib/read-xlsx'
import { writeXlsx } from '../../lib/xlsx'
import type { Cell } from '../../lib/xlsx'
import type { SheetColumn, SheetRow } from './api'
import { inEveryLanguage, m } from '../../lib/text'
import type { PlainMessage } from '../../lib/text'

interface Column {
  heading: PlainMessage
  kind: 'text' | 'money' | 'count' | 'grams'
  /** In letters, for what is wider than its heading. */
  width?: number
  guide: string | (() => string)
}

/** An amount for the examples, given in đồng: a T-shirt for 199.000 ₫ or for $19.90. */
const about = (dong: number) => (moneyDigits() === 0 ? dong : (dong / 10_000) * 10 ** moneyDigits())

const optionGuide = m.products_what_customers_choose_such_as_color()
const valueGuide = m.products_what_this_rows_variant()

/** In the order of the file. The API calls them the same. */
const columns: Record<SheetColumn, Column> = {
  title: {
    heading: m.product_name,
    kind: 'text',
    width: 32,
    guide: m.products_required_rows_with_same_name(),
  },
  category: {
    heading: m.category,
    kind: 'text',
    width: 18,
    guide: m.products_choose_from_list_or_type(),
  },
  option1: { heading: m.products_option_1, kind: 'text', guide: optionGuide },
  value1: { heading: m.products_value_1, kind: 'text', guide: valueGuide },
  option2: { heading: m.products_option_2, kind: 'text', guide: optionGuide },
  value2: { heading: m.products_value_2, kind: 'text', guide: valueGuide },
  option3: { heading: m.products_option_3, kind: 'text', guide: optionGuide },
  value3: { heading: m.products_value_3, kind: 'text', guide: valueGuide },
  sku: {
    heading: () => 'SKU',
    kind: 'text',
    width: 18,
    guide: m.products_each_variants_own_code_different(),
  },
  price: {
    heading: m.price,
    kind: 'money',
    guide: () =>
      m.products_required_selling_price_such_as({
        example: moneyDigits() === 0 ? about(199_000) : moneyText(about(199_000)),
      }),
  },
  compareAtPrice: {
    heading: m.compare_at_price,
    kind: 'money',
    guide: m.products_old_price_shown_crossed_out(),
  },
  unitCost: {
    heading: m.cost,
    kind: 'money',
    guide: m.products_customers_dont_see_it(),
  },
  stock: { heading: m.inventory, kind: 'count', guide: m.products_how_many_you_have() },
  weightG: { heading: m.weight_g, kind: 'grams', guide: m.products_in_grams() },
  description: {
    heading: m.description,
    kind: 'text',
    width: 50,
    guide: m.products_customers_read_it_on_products(),
  },
}
const keys = Object.keys(columns) as Array<SheetColumn>

/** What a column is called, for messages. */
export const columnHeading = (column: SheetColumn) => columns[column].heading()

/** The most rows in one file. The API has the same limit. */
const MAX_ROWS = 5000

const examples = (): Array<Partial<Record<SheetColumn, Cell>>> => [
  {
    title: m.products_crew_neck_t_shirt(),
    category: m.products_tops(),
    option1: m.color(),
    value1: m.products_black(),
    option2: 'Size',
    value2: 'M',
    sku: m.products_ts01_black_m(),
    price: amountCell(about(199_000)),
    compareAtPrice: amountCell(about(250_000)),
    unitCost: amountCell(about(90_000)),
    stock: 20,
    weightG: 180,
    description: m.products_cotton_soft_and_light(),
  },
  ...[
    [m.products_black(), 'L', m.products_ts01_black_l(), 15],
    [m.products_white(), 'M', m.products_ts01_white_m(), 12],
    [m.products_white(), 'L', m.products_ts01_white_l(), 0],
  ].map(([value1, value2, sku, stock]) => ({
    value1,
    value2,
    sku,
    price: amountCell(about(199_000)),
    compareAtPrice: amountCell(about(250_000)),
    unitCost: amountCell(about(90_000)),
    stock,
    weightG: 180,
  })),
  {
    title: m.products_canvas_tote_bag(),
    category: m.products_bags(),
    sku: m.products_tb01(),
    price: amountCell(about(150_000)),
    unitCost: amountCell(about(60_000)),
    stock: 30,
    weightG: 250,
  },
]

/** An empty Excel file to write products in, with an example and what each column is for. */
export function makeProductSheet(
  categories: ReadonlyArray<string>,
  hidden: ReadonlyArray<SheetColumn>,
) {
  const shown = keys.filter((key) => !hidden.includes(key))
  const headings = shown.map(columnHeading)
  return writeXlsx(headings, [], {
    name: m.products(),
    empty: shown.map((key) => {
      const { kind, width = 0 } = columns[key]
      return { kind: kind === 'text' || kind === 'money' ? kind : 'number', width }
    }),
    choices: shown.map((key) => (key === 'category' ? categories : undefined)),
    more: [
      {
        name: m.products_example(),
        headings,
        rows: examples().map((row) => shown.map((key) => row[key])),
      },
      {
        name: m.products_how_to_fill_it_in(),
        headings: [m.columns(), m.products_how_to_fill_it_in()],
        rows: shown.map((key) => {
          const { guide } = columns[key]
          return [columnHeading(key), typeof guide === 'string' ? guide : guide()]
        }),
      },
    ],
  })
}

const plain = (value: CellValue | undefined) =>
  value === null || value === undefined ? '' : String(value).normalize('NFC').trim()
/** "Tên sản phẩm *" is the same heading. */
const key = (text: string) =>
  text
    .replaceAll(/[*:\s]+/g, ' ')
    .trim()
    .toLowerCase()

/** "199.000 đ" as 199000. What's no number stays, and the API says so. */
function numberText(value: CellValue | undefined, kind: Exclude<Column['kind'], 'text'>) {
  if (typeof value === 'number') {
    // Excel shows 21,945 as 21,95 in the file's own columns.
    if (kind === 'money' && moneyDigits() > 0) return String(moneyAmount(value))
    const whole = Math.round(value)
    // A formula such as =A2*1,1 is off by very little.
    return Math.abs(value - whole) < 1e-6 ? String(whole) : plain(value)
  }
  const text = plain(value)
  if (kind === 'money') {
    const amount = parseMoney(text)
    return Number.isNaN(amount) ? text : String(amount)
  }
  return wholeDigits(kind === 'grams' ? text.replace(/\s*g$/i, '') : text) ?? text
}

/**
 * The products that were written in the file, with the columns that aren't read. Those in `hidden`
 * are for others. Throws what's wrong with the file.
 */
export function readProductSheet(
  [first = [], ...rows]: ReadonlyArray<ReadonlyArray<CellValue>>,
  hidden: ReadonlyArray<SheetColumn>,
): { rows: Array<SheetRow>; ignored: Array<string> } {
  const places = new Map<SheetColumn, number>()
  const ignored: Array<string> = []
  for (const [index, cell] of first.entries()) {
    const heading = plain(cell)
    if (key(heading) === '') continue
    const column = keys.find((one) =>
      inEveryLanguage(columns[one].heading).some((name) => key(name) === key(heading)),
    )
    if (!column || hidden.includes(column)) ignored.push(heading)
    else if (places.has(column))
      throw new Error(m.file_has_two_columns_called({ name: columnHeading(column) }))
    else places.set(column, index)
  }
  for (const column of ['title', 'price'] as const) {
    if (!places.has(column)) throw new Error(m.file_has_no_column({ name: columnHeading(column) }))
  }

  const filled = rows.flatMap((row, index) => {
    const cells = [...places].flatMap(([column, place]) => {
      const { kind } = columns[column]
      const text = kind === 'text' ? plain(row[place]) : numberText(row[place], kind)
      return text === '' ? [] : [[column, text] as const]
    })
    // After the headings, and counted from 1.
    return cells.length === 0 ? [] : [{ line: index + 2, ...Object.fromEntries(cells) }]
  })
  if (filled.length === 0) throw new Error(m.products_first_sheet_of_file())
  if (filled.length > MAX_ROWS) throw new Error(m.products_file_has_more_than_5000())
  return { rows: filled, ignored }
}
