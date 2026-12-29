import { m } from '../paraglide/messages'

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
}

export function readSite(): Site {
  const zalo = read('SHOP_ZALO').replaceAll(/\D/g, '')
  return {
    name: read('SHOP_NAME') || m.unnamed_shop(),
    description: read('SHOP_DESCRIPTION'),
    url: read('SHOP_URL').replace(/\/+$/, ''),
    hero: read('SHOP_HERO'),
    phone: read('SHOP_PHONE'),
    zalo: zalo && `https://zalo.me/${zalo}`,
    email: read('SHOP_EMAIL'),
    business: read('SHOP_BUSINESS_NAME'),
    taxCode: read('SHOP_TAX_CODE'),
    address: read('SHOP_ADDRESS'),
  }
}
