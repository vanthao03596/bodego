import { expect, test } from 'vitest'

import { checksum, transferCode, transferNote } from './vietqr'

test('the checksum matches the example in the VietQR specification', () => {
  const example =
    '00020101021238570010A00000072701270006970403011300110123456780208QRIBFTTA530370454061800005802VN62340107NPS68690819thanh toan don hang6304'
  expect(checksum(example)).toBe('2E2E')
})

test('a code has the account, the amount and the order in it', () => {
  const code = transferCode({
    bin: '970403',
    account: '0011012345678',
    amount: 180_000,
    note: transferNote('#1142'),
  })
  expect(code).toMatch(
    /^00020101021238570010A00000072701270006970403011300110123456780208QRIBFTTA530370454061800005802VN62100806DH11426304[0-9A-F]{4}$/,
  )
})
