import { strFromU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'

import { readXlsx } from '../../lib/read-xlsx'
import { makeProductSheet, readProductSheet } from './sheet'

const sheet = (number: number) => `xl/worksheets/sheet${number}.xml`

it('makes an empty file, whose example can be read back', async () => {
  const blob = makeProductSheet(['Áo', 'Túi & ví'], ['unitCost'])
  const file = new Uint8Array(await blob.arrayBuffer())
  const files = unzipSync(file)
  const first = strFromU8(files[sheet(1)])
  // The SKU is text, so that Excel leaves 0123 alone.
  expect(first).toContain('<col min="9" max="9" width="18" customWidth="1" style="5"/>')
  expect(first).toContain(
    `sqref="B2:B5001"><formula1>'Giá trị để chọn'!$A$2:$A$3</formula1></dataValidation>`,
  )
  expect(() => readProductSheet(readXlsx(file), [])).toThrow(/chưa có sản phẩm nào/)

  const filled = readXlsx(zipSync({ ...files, [sheet(1)]: files[sheet(2)] }))
  expect(filled[0]).not.toContain('Giá vốn')
  const { rows, ignored } = readProductSheet(filled, ['unitCost'])
  expect(ignored).toEqual([])
  expect(rows).toHaveLength(5)
  expect(rows[1]).toEqual({
    line: 3,
    value1: 'Đen',
    value2: 'L',
    sku: 'AT01-DEN-L',
    price: '199000',
    compareAtPrice: '250000',
    stock: '15',
    weightG: '180',
  })
})

it('takes amounts as people write them, and says which columns it leaves out', () => {
  const read = (...rows: Parameters<typeof readProductSheet>[0]) =>
    readProductSheet(rows, ['unitCost'])
  const { rows, ignored } = read(
    [' tên  sản PHẨM *', 'Giá', 'Tồn kho', 'Cân nặng (g)', 'SKU', 'Giá vốn', 'Ghi chú'],
    ['Áo', '199.000 đ', '1.200', '180 g', 8934567890123, 5, 'x'],
    [null, null, null, null, null, 5, 'chỉ có ghi chú'],
    ['Mũ', 199_000 * 1.1, 1.5, null, '0123'],
    ['Váy', '199,000 VNĐ', '-1', 'nhẹ'],
    ['Tất', '199k'],
  )
  expect(ignored).toEqual(['Giá vốn', 'Ghi chú'])
  expect(rows).toEqual([
    { line: 2, title: 'Áo', price: '199000', stock: '1200', weightG: '180', sku: '8934567890123' },
    { line: 4, title: 'Mũ', price: '218900', stock: '1.5', sku: '0123' },
    { line: 5, title: 'Váy', price: '199000', stock: '-1', weightG: 'nhẹ' },
    { line: 6, title: 'Tất', price: '199k' },
  ])
  expect(() => read(['Sản phẩm', 'Giá'], ['Áo', 1])).toThrow(/Tên sản phẩm/)
  expect(() => read(['Tên sản phẩm'], ['Áo'])).toThrow(/“Giá”/)
  expect(() => read(['Tên sản phẩm', 'Giá', 'giá'], ['Áo', 1])).toThrow(/hai cột/)
  expect(() => read(['Tên sản phẩm', 'Giá'], ...Array(5001).fill(['Áo', 1]))).toThrow(/5\.000 dòng/)
})
