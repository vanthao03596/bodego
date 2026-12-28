const read = (name: string) => process.env[name]?.trim() ?? ''

export const apiUrl = () => read('SHOP_API_URL') || 'http://localhost:8080'

/** The shop's own details, from the environment: see `.env.example`. */
export function readSite(currency?: string) {
  const zalo = read('SHOP_ZALO').replaceAll(/\D/g, '')
  return {
    name: read('SHOP_NAME') || '[Tên shop]',
    description: read('SHOP_DESCRIPTION'),
    url: read('SHOP_URL').replace(/\/+$/, ''),
    hero: read('SHOP_HERO'),
    phone: read('SHOP_PHONE'),
    zalo: zalo && `https://zalo.me/${zalo}`,
    email: read('SHOP_EMAIL'),
    business: read('SHOP_BUSINESS_NAME'),
    taxCode: read('SHOP_TAX_CODE'),
    address: read('SHOP_ADDRESS'),
    /** Whether customers can pay by bank transfer. */
    transfer: readBank(currency) !== undefined,
  }
}
export type Site = ReturnType<typeof readSite>

/** The account behind the VietQR codes, which only know đồng. */
export function readBank(currency?: string) {
  if (currency !== 'VND') return undefined
  const bank = {
    bin: read('SHOP_BANK_BIN'),
    name: read('SHOP_BANK_NAME'),
    account: read('SHOP_BANK_ACCOUNT').replaceAll(/\s/g, ''),
    holder: read('SHOP_BANK_HOLDER'),
  }
  return /^\d{6}$/.test(bank.bin) && bank.account ? bank : undefined
}
