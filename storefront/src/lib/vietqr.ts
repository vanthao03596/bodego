/**
 * The text inside a VietQR code, which every Vietnamese bank app reads: an EMVCo payment code with
 * NAPAS's fields. Each field is a two-digit tag, a two-digit length and the value.
 */
export function transferCode(to: { bin: string; account: string; amount: number; note: string }) {
  const receiver = field('00', to.bin) + field('01', to.account)
  const code =
    field('00', '01') +
    field('01', '12') + // Made for one payment.
    field('38', field('00', 'A000000727') + field('01', receiver) + field('02', 'QRIBFTTA')) +
    field('53', '704') + // VND.
    field('54', String(to.amount)) +
    field('58', 'VN') +
    field('62', field('08', to.note)) +
    '6304'
  return code + checksum(code)
}

/** What to write with the transfer. Banks drop signs like #. */
export const transferNote = (orderNumber: string) => `DH${orderNumber.replaceAll(/\W/g, '')}`

const field = (tag: string, value: string) => tag + String(value.length).padStart(2, '0') + value

/** CRC-16/CCITT-FALSE, over everything before it. */
export function checksum(text: string) {
  let crc = 0xffff
  for (const char of text) {
    crc ^= char.charCodeAt(0) << 8
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1
  }
  return (crc & 0xffff).toString(16).toUpperCase().padStart(4, '0')
}
