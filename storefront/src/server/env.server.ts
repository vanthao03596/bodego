import { m } from '../messages'

const read = (name: string) => process.env[name]?.trim() ?? ''

export const apiUrl = () => read('SHOP_API_URL') || 'http://localhost:8080'

/** The shop's own details, from the environment: see `.env.example`. Empty where it has none. */
export interface Site {
  name: string
  description: string
  url: string
  /** The collection at the top of the home page. */
  hero: string
  phone: string
  /** The address of a chat with the shop. */
  zalo: string
  email: string
  business: string
  taxCode: string
  address: string
  /** Whether customers can pay by bank transfer. */
  transfer: boolean
}

export function readSite(currency?: string): Site {
  const zalo = read('SHOP_ZALO').replaceAll(/\D/g, '')
  return {
    name: read('SHOP_NAME') || m.unnamedShop,
    description: read('SHOP_DESCRIPTION'),
    url: read('SHOP_URL').replace(/\/+$/, ''),
    hero: read('SHOP_HERO'),
    phone: read('SHOP_PHONE'),
    zalo: zalo && `https://zalo.me/${zalo}`,
    email: read('SHOP_EMAIL'),
    business: read('SHOP_BUSINESS_NAME'),
    taxCode: read('SHOP_TAX_CODE'),
    address: read('SHOP_ADDRESS'),
    transfer: readBank(currency) !== undefined,
  }
}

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
