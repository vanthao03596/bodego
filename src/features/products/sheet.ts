import { wholeDigits } from '../../lib/format'
import { amountCell, moneyAmount, moneyDigits, moneyText, parseMoney } from '../../lib/money'
import type { CellValue } from '../../lib/read-xlsx'
import { writeXlsx } from '../../lib/xlsx'
import type { Cell } from '../../lib/xlsx'
import type { SheetColumn, SheetRow } from './api'
import { t } from '../../lib/text'
import type { EveryLanguage, PlainText } from '../../lib/text'

interface Column {
  heading: PlainText | 'SKU'
  kind: 'text' | 'money' | 'count' | 'grams'
  /** In letters, for what is wider than its heading. */
  width?: number
  guide: string | (() => string)
}

/** An amount for the examples, given in đồng: a T-shirt for 199.000 ₫ or for $19.90. */
const about = (dong: number) => (moneyDigits() === 0 ? dong : (dong / 10_000) * 10 ** moneyDigits())

const optionGuide = t(
  'Thứ khách chọn, như Màu hoặc Size. Chỉ cần điền ở dòng đầu của sản phẩm. Để trống nếu sản phẩm không có phân loại.',
)
const valueGuide = t('Của biến thể ở dòng này, như Đen hoặc M.')

/** In the order of the file. The API calls them the same. */
const columns: Record<SheetColumn, Column> = {
  title: {
    heading: 'Tên sản phẩm',
    kind: 'text',
    width: 32,
    guide: t(
      'Bắt buộc. Các dòng cùng tên là các biến thể của một sản phẩm. Để trống: thêm một biến thể của sản phẩm ở dòng trên.',
    ),
  },
  category: {
    heading: 'Danh mục // one',
    kind: 'text',
    width: 18,
    guide: t(
      'Chọn trong danh sách, hoặc gõ tên danh mục mới. Chỉ cần điền ở dòng đầu của sản phẩm.',
    ),
  },
  option1: { heading: 'Phân loại 1', kind: 'text', guide: optionGuide },
  value1: { heading: 'Giá trị 1', kind: 'text', guide: valueGuide },
  option2: { heading: 'Phân loại 2', kind: 'text', guide: optionGuide },
  value2: { heading: 'Giá trị 2', kind: 'text', guide: valueGuide },
  option3: { heading: 'Phân loại 3', kind: 'text', guide: optionGuide },
  value3: { heading: 'Giá trị 3', kind: 'text', guide: valueGuide },
  sku: {
    heading: 'SKU',
    kind: 'text',
    width: 18,
    guide: t('Mã riêng của từng biến thể, không trùng với mã khác. Có thể để trống.'),
  },
  price: {
    heading: 'Giá',
    kind: 'money',
    guide: () =>
      t('Bắt buộc. Giá bán, như {example}.', {
        example: moneyDigits() === 0 ? about(199_000) : moneyText(about(199_000)),
      }),
  },
  compareAtPrice: {
    heading: 'Giá so sánh',
    kind: 'money',
    guide: t('Giá cũ, hiện gạch ngang cạnh giá bán. Có thể để trống.'),
  },
  unitCost: {
    heading: 'Giá vốn',
    kind: 'money',
    guide: t('Khách không thấy. Có thể để trống.'),
  },
  stock: { heading: 'Tồn kho', kind: 'count', guide: t('Số lượng đang có. Để trống là 0.') },
  weightG: { heading: 'Cân nặng (g)', kind: 'grams', guide: t('Số gam. Có thể để trống.') },
  description: {
    heading: 'Mô tả',
    kind: 'text',
    width: 50,
    guide: t(
      'Khách đọc trên trang sản phẩm. Nhấn Alt + Enter để xuống dòng. Chỉ cần điền ở dòng đầu của sản phẩm.',
    ),
  },
}
const keys = Object.keys(columns) as Array<SheetColumn>

/** What a column is called, for messages. */
export function columnHeading(column: SheetColumn) {
  const { heading } = columns[column]
  return heading === 'SKU' ? heading : t(heading)
}

/** The most rows in one file. The API has the same limit. */
const MAX_ROWS = 5000

const examples = (): Array<Partial<Record<SheetColumn, Cell>>> => [
  {
    title: t('Áo thun cổ tròn'),
    category: t('Áo'),
    option1: t('Màu'),
    value1: t('Đen'),
    option2: 'Size',
    value2: 'M',
    sku: t('AT01-DEN-M'),
    price: amountCell(about(199_000)),
    compareAtPrice: amountCell(about(250_000)),
    unitCost: amountCell(about(90_000)),
    stock: 20,
    weightG: 180,
    description: t('Vải cotton, mềm và thoáng.'),
  },
  ...[
    [t('Đen'), 'L', t('AT01-DEN-L'), 15],
    [t('Trắng'), 'M', t('AT01-TRANG-M'), 12],
    [t('Trắng'), 'L', t('AT01-TRANG-L'), 0],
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
    title: t('Túi vải bố'),
    category: t('Túi'),
    sku: t('TV01'),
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
    name: t('Sản phẩm'),
    empty: shown.map((key) => {
      const { kind, width = 0 } = columns[key]
      return { kind: kind === 'text' || kind === 'money' ? kind : 'number', width }
    }),
    choices: shown.map((key) => (key === 'category' ? categories : undefined)),
    more: [
      { name: t('Ví dụ'), headings, rows: examples().map((row) => shown.map((key) => row[key])) },
      {
        name: t('Cách điền'),
        headings: [t('Cột'), t('Cách điền')],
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
  written: EveryLanguage,
): { rows: Array<SheetRow>; ignored: Array<string> } {
  const headingsOf = (column: SheetColumn) => {
    const { heading } = columns[column]
    return heading === 'SKU' ? [heading] : written(heading)
  }
  const places = new Map<SheetColumn, number>()
  const ignored: Array<string> = []
  for (const [index, cell] of first.entries()) {
    const heading = plain(cell)
    if (key(heading) === '') continue
    const column = keys.find((one) => headingsOf(one).some((name) => key(name) === key(heading)))
    if (!column || hidden.includes(column)) ignored.push(heading)
    else if (places.has(column))
      throw new Error(
        t('File có hai cột “{name}”. Hãy bỏ bớt một cột.', { name: columnHeading(column) }),
      )
    else places.set(column, index)
  }
  for (const column of ['title', 'price'] as const) {
    if (!places.has(column))
      throw new Error(
        t('File không có cột “{name}” ở dòng đầu. Hãy điền vào file mẫu.', {
          name: columnHeading(column),
        }),
      )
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
  if (filled.length === 0)
    throw new Error(
      t('Trang tính đầu tiên của file chưa có sản phẩm nào. Hãy điền từ dòng thứ hai.'),
    )
  if (filled.length > MAX_ROWS)
    throw new Error(
      t(
        'File có hơn 5.000 dòng. Hãy chia thành nhiều file, các dòng của một sản phẩm ở cùng một file.',
      ),
    )
  return { rows: filled, ignored }
}
