import { strFromU8, unzipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'

import { applyRegion, shopRegion } from './region'
import { writeXlsx } from './xlsx'

const vietnam = shopRegion().region
afterEach(() => applyRegion(vietnam))

async function sheet(...row: Parameters<typeof writeXlsx>[1][number]) {
  const file = writeXlsx(['Cột'], [row])
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()))
  return strFromU8(files['xl/worksheets/sheet1.xml'])
}

it('keeps text as text, also a phone number or what looks like a formula', async () => {
  const text = await sheet('0901234567', '=1+1', 'Áo <b> & "quần"\u0001')
  expect(text).toContain('<t xml:space="preserve">0901234567</t>')
  expect(text).toContain('<t xml:space="preserve">=1+1</t>')
  expect(text).toContain('Áo &lt;b&gt; &amp; &quot;quần&quot;</t>')
  expect(text).not.toContain('<f>')
})

it("writes numbers and the shop's times the way Excel counts them", async () => {
  const text = await sheet(
    330_000,
    new Date('2026-01-01T17:00Z'),
    new Date('2026-01-02T05:00Z'),
    null,
  )
  expect(text).toContain('<v>330000</v>')
  expect(text).toContain('<c s="3"><v>46024</v></c><c s="4"><v>46024.5</v></c><c/>')
})

it('writes amounts in whole units of the currency, with its cents', async () => {
  expect(await sheet({ amount: 330_000 })).toContain('<c s="2"><v>330000</v></c>')
  applyRegion({ ...vietnam, currency: 'SGD', currencyDigits: 2, locale: 'en-SG' })
  expect(await sheet({ amount: 123_450 })).toContain('<c s="6"><v>1234.5</v></c>')
})
