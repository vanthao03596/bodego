import type { CountryCode } from 'libphonenumber-js/min'

import { shopCountry } from './region'

const load = async () => {
  const [library, { default: examples }] = await Promise.all([
    import('libphonenumber-js/min'),
    import('libphonenumber-js/examples.mobile.json'),
  ])
  return { ...library, examples }
}

/**
 * Knows the numbers of every country. It's loaded for shops outside Vietnam and for an address in
 * another country: a shop in Vietnam seldom needs its 30 KB.
 */
let library: Awaited<ReturnType<typeof load>> | undefined

export async function loadPhoneNumbers() {
  try {
    library ??= await load()
  } catch {
    // Without it numbers are shown with their country code, and the API still checks them.
  }
}

const isKnown = (country: string): country is CountryCode =>
  library?.isSupportedCountry(country) ?? false

/** The way people in the shop's country write a number. One from elsewhere has its country code. */
export function formatPhone(phone: string, country = shopCountry()) {
  if (country === 'VN' && phone.startsWith('+84')) return phone.replace(/^\+84(?=\d{9,10}$)/, '0')
  // What someone may not see has dots in it: "+65 ••••4567".
  const number = /^\+\d+$/.test(phone) ? library?.parsePhoneNumberFromString(phone) : undefined
  if (!library || !number) return phone
  return isKnown(country) && number.countryCallingCode === library.getCountryCallingCode(country)
    ? number.formatNational()
    : number.formatInternational()
}

/** A mobile number, a landline with its area code, or a number of another country. */
const vietnamese = /^((\+84|0084|0)([35789]\d{8}|2\d{9})|(\+|00)(?!84)[1-9]\d{7,14})$/
const anywhere = /^\+?\d{5,17}$/

/** Whether the API takes it. Without a country code it's a number of this country. */
export function isPhone(text: string, country: string) {
  const digits = text.normalize('NFKC').replaceAll(/[ .()/-]/g, '')
  if (country === 'VN') return vietnamese.test(digits)
  if (!anywhere.test(digits)) return false
  if (!library) return true
  const number = library.parsePhoneNumberFromString(
    digits.replace(/^00/, '+'),
    isKnown(country) ? country : undefined,
  )
  if (!number?.isPossible()) return false
  // A zero that isn't dialed there is of a number from another country, except in Italy.
  return !number.nationalNumber.startsWith('0') || number.isValid()
}

/** For a message: "8123 4567" in Singapore. */
export const phoneExample = (country: string) =>
  country === 'VN'
    ? '0901 234 567'
    : (isKnown(country) &&
        library?.getExampleNumber(country, library.examples)?.formatNational()) ||
      '+84 901 234 567'
