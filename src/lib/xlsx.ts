import { strToU8, zipSync } from 'fflate'

import { moneyDigits, moneyValue } from './money'
import type { Amount } from './money'
import { shopRegion } from './region'
import { m } from './text'

/*
 * Writes a plain Excel file: a sheet with a heading, or a few. Excel opens a CSV with Vietnamese text or
 * phone numbers wrongly on many computers; in this format text, numbers and days stay what they are.
 */

export type Cell = string | number | Date | Amount | null | undefined

const xml = (text: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${text}`
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packages = 'http://schemas.openxmlformats.org/package/2006'
const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

const escape = (text: string) =>
  text
    // XML can't hold these at all, and Excel no longer cells.
    // oxlint-disable-next-line no-control-regex -- control characters are what it looks for
    .replaceAll(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .slice(0, 32_767)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

/** The places in `cellXfs` below. */
const style = { heading: 1, number: 2, day: 3, time: 4, text: 5, cents: 6 }
const moneyStyle = () => (moneyDigits() === 0 ? style.number : style.cents)
const styles = (day: string, time: string) =>
  xml(
    `<styleSheet xmlns="${main}">` +
      `<numFmts count="2"><numFmt numFmtId="164" formatCode="${day}"/><numFmt numFmtId="165" formatCode="${day}\\ ${time}"/></numFmts>` +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      [3, 164, 165, 49, 4]
        .map(
          (format) =>
            `<xf numFmtId="${format}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
        )
        .join('') +
      '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  )

/** Days since the end of 1899, by the clock on the shop's wall: Excel knows no time zones. */
const serial = (date: Date) => shopRegion().clock.at(date).getTime() / 86_400_000 + 25_569

function cell(value: Cell, heading: boolean, plain: boolean) {
  if (value === null || value === undefined || value === '') return '<c/>'
  if (typeof value === 'number')
    return plain ? `<c><v>${value}</v></c>` : `<c s="${style.number}"><v>${value}</v></c>`
  if (typeof value === 'object' && 'amount' in value)
    return `<c s="${moneyStyle()}"><v>${moneyValue(value.amount)}</v></c>`
  if (value instanceof Date) {
    const days = serial(value)
    return `<c s="${Number.isInteger(days) ? style.day : style.time}"><v>${days}</v></c>`
  }
  const look = heading ? ` s="${style.heading}"` : ''
  return `<c t="inlineStr"${look}><is><t xml:space="preserve">${escape(value)}</t></is></c>`
}

const width = (value: Cell) =>
  value instanceof Date
    ? 18
    : typeof value === 'number' || (typeof value === 'object' && value !== null)
      ? 14
      : (value?.length ?? 0) + 2

interface SheetOptions {
  /** What the sheet is called. */
  name?: string
  /**
   * What each column offers in a list, for someone to fill in. They can still type something else.
   * The values are on a sheet of their own, the last one.
   */
  choices?: ReadonlyArray<ReadonlyArray<string> | undefined>
  /** Shows numbers as they are: 180,5 instead of 181. */
  plain?: boolean
  /**
   * What goes in each column of a file that starts empty. Excel leaves alone what is typed in a
   * text column: elsewhere 0123 becomes 123, and the size 3-4 a day in April.
   */
  empty?: ReadonlyArray<{ kind: 'text' | 'number' | 'money'; width: number }>
  /** More sheets, to read. */
  more?: ReadonlyArray<{
    name: string
    headings: ReadonlyArray<string>
    rows: ReadonlyArray<ReadonlyArray<Cell>>
  }>
}

/** How many rows of a file that starts empty offer the choices. */
const EMPTY_ROWS = 5000

/** 0 is A, 26 is AA. */
const columnName = (index: number): string =>
  (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') +
  String.fromCharCode(65 + (index % 26))

const choiceSheet = m.values_to_choose_from()

/** A sheet with a heading that stays in view. `after` goes below its rows. */
function sheetXml(
  headings: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<Cell>>,
  { plain = false, empty }: Pick<SheetOptions, 'plain' | 'empty'>,
  after = '',
) {
  const columns = headings.map((heading, index) => {
    const size = Math.min(
      50,
      rows.reduce(
        (most, row) => Math.max(most, width(row[index])),
        Math.max(width(heading) + 2, empty?.[index].width ?? 0),
      ),
    )
    const kind = empty?.[index].kind
    const look = kind ? ` style="${kind === 'money' ? moneyStyle() : style[kind]}"` : ''
    return `<col min="${index + 1}" max="${index + 1}" width="${size}" customWidth="1"${look}/>`
  })
  const rowXml = (row: ReadonlyArray<Cell>, index: number) =>
    `<row>${row.map((value) => cell(value, index === 0, plain)).join('')}</row>`
  return (
    `<worksheet xmlns="${main}">` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${columns.join('')}</cols>` +
    `<sheetData>${[headings, ...rows].map(rowXml).join('')}</sheetData>${after}</worksheet>`
  )
}

export function writeXlsx(
  headings: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<Cell>>,
  { name = 'Sheet1', choices = [], plain, empty, more = [] }: SheetOptions = {},
): Blob {
  const last = empty ? EMPTY_ROWS + 1 : Math.max(2, rows.length + 1)
  const offered = headings.flatMap((heading, column) => {
    const values = choices[column]
    return values && values.length > 0 ? [{ heading, column, values }] : []
  })
  const lists = offered.map(({ column, values }, index) => {
    const [cells, list] = [columnName(column), columnName(index)]
    return (
      `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${cells}2:${cells}${last}">` +
      `<formula1>'${choiceSheet}'!$${list}$2:$${list}$${values.length + 1}</formula1></dataValidation>`
    )
  })
  const validations =
    lists.length > 0
      ? `<dataValidations count="${lists.length}">${lists.join('')}</dataValidations>`
      : ''
  const sheets = [
    { name, text: sheetXml(headings, rows, { plain, empty }, validations) },
    ...more.map((one) => ({ name: one.name, text: sheetXml(one.headings, one.rows, { plain }) })),
  ]
  if (offered.length > 0) {
    const longest = Math.max(...offered.map(({ values }) => values.length))
    const values = Array.from({ length: longest }, (_, row) =>
      offered.map((one) => one.values[row]),
    )
    sheets.push({
      name: choiceSheet,
      text: sheetXml(
        offered.map(({ heading }) => heading),
        values,
        { plain },
      ),
    })
  }
  const each = (part: (number: number, name: string) => string) =>
    sheets.map((one, index) => part(index + 1, escape(one.name))).join('')

  const { region } = shopRegion()
  const files = {
    '[Content_Types].xml':
      `<Types xmlns="${packages}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="${types}.sheet.main+xml"/>` +
      each(
        (number) =>
          `<Override PartName="/xl/worksheets/sheet${number}.xml" ContentType="${types}.worksheet+xml"/>`,
      ) +
      `<Override PartName="/xl/styles.xml" ContentType="${types}.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${packages}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':
      `<workbook xmlns="${main}" xmlns:r="${office}"><sheets>` +
      each((number, title) => `<sheet name="${title}" sheetId="${number}" r:id="rId${number}"/>`) +
      '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      `<Relationships xmlns="${packages}/relationships">` +
      each(
        (number) =>
          `<Relationship Id="rId${number}" Type="${office}/worksheet" Target="worksheets/sheet${number}.xml"/>`,
      ) +
      `<Relationship Id="rId${sheets.length + 1}" Type="${office}/styles" Target="styles.xml"/></Relationships>`,
    ...Object.fromEntries(
      sheets.map(({ text }, index) => [`xl/worksheets/sheet${index + 1}.xml`, text]),
    ),
  }
  const zip = zipSync({
    ...Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(xml(text))])),
    'xl/styles.xml': strToU8(
      styles(
        region.dateFormat.toLowerCase(),
        region.timeFormat === '24h' ? 'hh:mm' : 'h:mm\\ AM/PM',
      ),
    ),
  })
  return new Blob([zip], { type: `${types}.sheet` })
}
