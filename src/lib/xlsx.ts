import { strToU8, zipSync } from 'fflate'

import { shopRegion } from './region'

/*
 * Writes a plain Excel file: one sheet with a heading. Excel opens a CSV with Vietnamese text or
 * phone numbers wrongly on many computers; in this format text, numbers and days stay what they are.
 */

export type Cell = string | number | Date | null | undefined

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
const style = { heading: 1, number: 2, day: 3, time: 4 }
const styles = (day: string, time: string) =>
  xml(
    `<styleSheet xmlns="${main}">` +
      `<numFmts count="2"><numFmt numFmtId="164" formatCode="${day}"/><numFmt numFmtId="165" formatCode="${day}\\ ${time}"/></numFmts>` +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      [3, 164, 165]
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
  if (value instanceof Date) {
    const days = serial(value)
    return `<c s="${Number.isInteger(days) ? style.day : style.time}"><v>${days}</v></c>`
  }
  const look = heading ? ` s="${style.heading}"` : ''
  return `<c t="inlineStr"${look}><is><t xml:space="preserve">${escape(value)}</t></is></c>`
}

const width = (value: Cell) =>
  value instanceof Date ? 18 : typeof value === 'number' ? 14 : (value?.length ?? 0) + 2

interface SheetOptions {
  /**
   * What each column offers in a list, for someone to fill in. They can still type something else.
   * The values are on a second sheet.
   */
  choices?: ReadonlyArray<ReadonlyArray<string> | undefined>
  /** Shows numbers as they are: 180,5 instead of 181. */
  plain?: boolean
}

/** 0 is A, 26 is AA. */
const columnName = (index: number): string =>
  (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') +
  String.fromCharCode(65 + (index % 26))

const choiceSheet = 'Giá trị để chọn'

export function writeXlsx(
  headings: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<Cell>>,
  { choices = [], plain = false }: SheetOptions = {},
): Blob {
  const widths = headings.map((heading, index) =>
    Math.min(
      50,
      rows.reduce((most, row) => Math.max(most, width(row[index])), width(heading) + 2),
    ),
  )
  const rowXml = (row: ReadonlyArray<Cell>, index: number) =>
    `<row>${row.map((value) => cell(value, index === 0, plain)).join('')}</row>`
  const offered = headings.flatMap((heading, column) => {
    const values = choices[column]
    return values && values.length > 0 ? [{ heading, column, values }] : []
  })
  const lists = offered.map(({ column, values }, index) => {
    const [cells, list] = [columnName(column), columnName(index)]
    return (
      `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${cells}2:${cells}${Math.max(2, rows.length + 1)}">` +
      `<formula1>'${choiceSheet}'!$${list}$2:$${list}$${values.length + 1}</formula1></dataValidation>`
    )
  })
  const sheet =
    `<worksheet xmlns="${main}">` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${widths.map((size, i) => `<col min="${i + 1}" max="${i + 1}" width="${size}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${[headings, ...rows].map(rowXml).join('')}</sheetData>` +
    (lists.length > 0
      ? `<dataValidations count="${lists.length}">${lists.join('')}</dataValidations>`
      : '') +
    '</worksheet>'
  const longest = Math.max(0, ...offered.map(({ values }) => values.length))
  const values = [
    offered.map(({ heading }) => heading),
    ...Array.from({ length: longest }, (_, row) => offered.map((one) => one.values[row])),
  ]
  const second = offered.length > 0

  const { region } = shopRegion()
  const files = {
    '[Content_Types].xml':
      `<Types xmlns="${packages}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="${types}.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}.worksheet+xml"/>` +
      (second
        ? `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="${types}.worksheet+xml"/>`
        : '') +
      `<Override PartName="/xl/styles.xml" ContentType="${types}.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${packages}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':
      `<workbook xmlns="${main}" xmlns:r="${office}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/>` +
      (second ? `<sheet name="${choiceSheet}" sheetId="2" r:id="rId3"/>` : '') +
      '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      `<Relationships xmlns="${packages}/relationships"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/>` +
      (second
        ? `<Relationship Id="rId3" Type="${office}/worksheet" Target="worksheets/sheet2.xml"/>`
        : '') +
      `<Relationship Id="rId2" Type="${office}/styles" Target="styles.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': sheet,
    ...(second && {
      'xl/worksheets/sheet2.xml': `<worksheet xmlns="${main}"><sheetData>${values.map(rowXml).join('')}</sheetData></worksheet>`,
    }),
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
