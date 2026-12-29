import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it, onTestFinished } from 'vitest'

import { readXlsx } from '../../lib/read-xlsx'
import { applyRegion, shopRegion } from '../../lib/region'
import type { SheetRow, Spec } from './api'
import { everyLanguage } from '../../lib/text'
import { makeSheet, readSheet } from './sheet'

const spec = (id: number, name: string, type: Spec['type'], values: Array<string> = []): Spec => ({
  id,
  name,
  type,
  unit: type === 'number' ? 'g/m²' : null,
  filter: false,
  values: values.map((value, index) => ({ id: id * 10 + index, name: value })),
  productCount: 0,
})
const specs = [
  spec(1, 'Chất liệu', 'choices', ['Cotton', 'Linen']),
  spec(2, 'Định lượng', 'number'),
  spec(3, 'Có lót', 'boolean'),
  spec(4, 'Bảo quản', 'text'),
]
const blank = { values: [], text: null, number: null, yes: null }
const tee: SheetRow = {
  id: 1200,
  title: 'Áo <thun>',
  category: 'Áo',
  specs: [
    { ...blank, id: 1, values: [{ name: 'Cotton' }, { name: 'Linen' }] },
    { ...blank, id: 2, number: 180.5 },
    { ...blank, id: 3, yes: false },
    { ...blank, id: 4, text: 'Giặt lạnh\nKhông sấy' },
  ],
}
const bytes = async (file: Blob) => new Uint8Array(await file.arrayBuffer())

const written = await everyLanguage()

it('reads back the file that it makes', async () => {
  const file = await bytes(makeSheet([tee, { ...tee, id: 7, specs: [] }], specs))
  expect(readSheet(readXlsx(file), specs, written)).toEqual({
    specIds: [1, 2, 3, 4],
    unknown: [],
    rows: [
      {
        line: 2,
        productId: 1200,
        title: 'Áo <thun>',
        cells: ['Cotton; Linen', '180.5', 'Không', 'Giặt lạnh\nKhông sấy'],
      },
      { line: 3, productId: 7, title: 'Áo <thun>', cells: ['', '', '', ''] },
    ],
  })
  const sheet = strFromU8(unzipSync(file)['xl/worksheets/sheet1.xml'])
  expect(sheet).toContain(
    `sqref="D2:D3"><formula1>'Giá trị để chọn'!$A$2:$A$3</formula1></dataValidation>`,
  )
})

it('reads what Excel saves: shared texts, gaps, days and formulas', () => {
  const xml = (text: string) => strToU8(`<?xml version="1.0"?>${text}`)
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  const file = zipSync({
    'xl/workbook.xml': xml(
      `<workbook ${main} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" sheetId="3" r:id="rId9"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': xml(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Target="/xl/worksheets/a.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': xml(
      `<sst ${main}><si><t>Mã</t></si><si><r><t>Áo </t></r><r><t>len</t></r><rPh><t>x</t></rPh></si></sst>`,
    ),
    'xl/styles.xml': xml(
      `<styleSheet ${main}><numFmts><numFmt numFmtId="164" formatCode="[Red]0"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`,
    ),
    'xl/worksheets/a.xml': xml(
      `<worksheet ${main}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="3"><c r="B3" t="s"><v>1</v></c><c r="D3" s="1"><v>5</v></c><c r="E3" s="2"><v>46024</v></c><c r="AA3" t="str"><f>A1</f><v>Mã</v></c><c r="AB3" t="b"><v>1</v></c></row></sheetData></worksheet>`,
    ),
  })
  const [first, second, third] = readXlsx(file)
  expect([first, second]).toEqual([['Mã'], []])
  expect(third.slice(0, 6)).toEqual([null, 'Áo len', null, 5, '02/01/2026', null])
  expect(third.slice(26)).toEqual(['Mã', true])
  expect(() => readXlsx(strToU8('a,b'))).toThrow(/Không đọc được/)
})

it.each([
  ['vi-VN', '0.500', '0.500'],
  ['vi-VN', '1.200.000', '1200000'],
  ['en-US', '1,200', '1200'],
  ['en-US', '1,200.5 g/m²', '1200.5'],
  ['en-US', '1.200', '1.200'],
  ['en-US', '1,5', '1.5'],
])('takes numbers as the country writes them: %s %s', (locale, text, number) => {
  const { region } = shopRegion()
  applyRegion({ ...region, locale })
  onTestFinished(() => applyRegion(region))
  const sheet = readSheet(
    [
      ['Mã sản phẩm', 'Định lượng'],
      [1, text],
    ],
    specs,
    written,
  )
  expect(sheet.rows[0].cells).toEqual([number])
})

it('takes numbers as people write them, and says which columns it knows', () => {
  const read = (...rows: Parameters<typeof readSheet>[0]) => readSheet(rows, specs, written)
  const amounts = ['1.200,5', '1.200', '180,5 g/m²', '180.5', 'nặng', 12]
  const sheet = read(
    [' mã sản PHẨM ', 'Định lượng', 'Ghi chú', null],
    ...amounts.map((amount, index) => [index + 1, amount, 'x']),
    [null, null, 'chỉ có ghi chú'],
    [null, 5],
  )
  expect(sheet.unknown).toEqual(['Ghi chú'])
  expect(sheet.rows.map(({ cells }) => cells[0])).toEqual([
    '1200.5',
    '1200',
    '180.5',
    '180.5',
    'nặng',
    '12',
    '5',
  ])
  expect(sheet.rows.at(-1)).toMatchObject({ line: 9, productId: 0 })
  expect(() => read(['Sản phẩm', 'Chất liệu'], ['Áo', 'Len'])).toThrow(/Mã sản phẩm/)
  expect(() => read(['Mã sản phẩm', 'Ghi chú'], [1, 'x'])).toThrow(/cột nào/)
  expect(() => read(['Mã sản phẩm', 'Chất liệu', 'chất liệu'], [1])).toThrow(/hai cột/)
  expect(() => read(['Mã sản phẩm', 'Chất liệu'], [])).toThrow(/dòng nào/)
})
