/**
 * The banks that take a transfer from a VietQR code, by their number at NAPAS. From
 * https://api.vietqr.io/v2/banks, the ones it marks as able to receive.
 */
const banks = {
  970436: ['Vietcombank', 'Ngoại thương Việt Nam'],
  970415: ['VietinBank', 'Công thương Việt Nam'],
  970418: ['BIDV', 'Đầu tư và Phát triển Việt Nam'],
  970405: ['Agribank', 'Nông nghiệp và Phát triển Nông thôn'],
  970422: ['MB', 'Quân đội'],
  970407: ['Techcombank', 'Kỹ thương Việt Nam'],
  970416: ['ACB', 'Á Châu'],
  970432: ['VPBank', 'Việt Nam Thịnh Vượng'],
  970423: ['TPBank', 'Tiên Phong'],
  970403: ['Sacombank', 'Sài Gòn Thương Tín'],
  970437: ['HDBank', 'Phát triển TP. Hồ Chí Minh'],
  970441: ['VIB', 'Quốc tế Việt Nam'],
  970443: ['SHB', 'Sài Gòn - Hà Nội'],
  970448: ['OCB', 'Phương Đông'],
  970426: ['MSB', 'Hàng Hải Việt Nam'],
  970431: ['Eximbank', 'Xuất Nhập khẩu Việt Nam'],
  970440: ['SeABank', 'Đông Nam Á'],
  970449: ['LPBank', 'Lộc Phát Việt Nam'],
  970454: ['BVBank', 'Bản Việt'],
  970425: ['ABBANK', 'An Bình'],
  970428: ['Nam A Bank', 'Nam Á'],
  970409: ['Bac A Bank', 'Bắc Á'],
  970412: ['PVcomBank', 'Đại Chúng Việt Nam'],
  970427: ['VietABank', 'Việt Á'],
  970429: ['SCB', 'Sài Gòn'],
  970419: ['NCB', 'Quốc Dân'],
  970452: ['KienlongBank', 'Kiên Long'],
  970433: ['VietBank', 'Việt Nam Thương Tín'],
  970430: ['PGBank', 'Thịnh vượng và Phát triển'],
  970438: ['BAOVIET Bank', 'Bảo Việt'],
  970400: ['Saigonbank', 'Sài Gòn Công Thương'],
  970446: ['Co-opBank', 'Hợp tác xã Việt Nam'],
  970414: ['MBV', 'Việt Nam Hiện Đại'],
  970444: ['VCBNeo', 'Ngoại thương Công nghệ số'],
  970424: ['Shinhan Bank', 'Shinhan Việt Nam'],
  970457: ['Woori Bank', 'Woori Việt Nam'],
  970434: ['Indovina Bank', 'Indovina'],
  422589: ['CIMB', 'CIMB Việt Nam'],
  668888: ['KBank', 'Kasikornbank'],
  970462: ['Kookmin Hà Nội', 'Kookmin, chi nhánh Hà Nội'],
  970463: ['Kookmin TP. HCM', 'Kookmin, chi nhánh TP. Hồ Chí Minh'],
  963388: ['Timo', 'Ngân hàng số của BVBank'],
  546034: ['CAKE', 'Ngân hàng số của VPBank'],
  546035: ['Ubank', 'Ngân hàng số của VPBank'],
  971133: ['PVcomBank Pay', 'Ngân hàng số của PVcomBank'],
  971025: ['MoMo', 'Ví điện tử'],
  971101: ['ZaloPay', 'Ví điện tử'],
} satisfies Record<number, [name: string, full: string]>

/** To choose from, and to search by either name. */
export const bankOptions = Object.entries<[string, string]>(banks)
  .map(([bin, [name, full]]) => ({ id: Number(bin), name: `${name} (${full})` }))
  .sort((a, b) => a.name.localeCompare(b.name, 'vi'))

/** The number of a bank that another service names its own way, such as "MB Bank". Empty if it isn't clear. */
export function bankNumber(name: string) {
  const short = (text: string) => text.toLowerCase().replaceAll(/bank|[^a-z]/g, '')
  const found = Object.entries<[string, string]>(banks).filter(
    ([, [one]]) => short(one) === short(name),
  )
  return found.length === 1 ? found[0][0] : ''
}

/** What customers read. */
export const bankName = (bin: string) =>
  (banks as Record<string, [string, string] | undefined>)[bin]?.[0] ?? ''
