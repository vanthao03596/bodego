import type { AddressForm } from './model'

/** The wards of each province and city. */
export type Units = Record<string, ReadonlyArray<string>>

/**
 * `vietnam-units.json` has the 34 provinces and 3,321 wards since July 2025, with the
 * communes of Đồng Nai and Bắc Ninh that became wards in 2026. It was put together from
 * the npm packages vietnam-address-database and vn-local-divisions (both MIT), which agree.
 */
export const loadUnits = async (): Promise<Units> => (await import('./vietnam-units.json')).default

/** Provinces until July 2025, and the one they are part of now. */
const merged: Record<string, ReadonlyArray<string>> = {
  'Tuyên Quang': ['Hà Giang'],
  'Lào Cai': ['Yên Bái'],
  'Thái Nguyên': ['Bắc Kạn'],
  'Phú Thọ': ['Vĩnh Phúc', 'Hòa Bình'],
  'Bắc Ninh': ['Bắc Giang'],
  'Hưng Yên': ['Thái Bình'],
  'Hải Phòng': ['Hải Dương'],
  'Ninh Bình': ['Hà Nam', 'Nam Định'],
  'Quảng Trị': ['Quảng Bình'],
  'Đà Nẵng': ['Quảng Nam'],
  'Quảng Ngãi': ['Kon Tum'],
  'Gia Lai': ['Bình Định'],
  'Khánh Hòa': ['Ninh Thuận'],
  'Lâm Đồng': ['Bình Thuận', 'Đắk Nông'],
  'Đắk Lắk': ['Phú Yên'],
  'Hồ Chí Minh': ['Bình Dương', 'Bà Rịa - Vũng Tàu'],
  'Đồng Nai': ['Bình Phước'],
  'Tây Ninh': ['Long An'],
  'Cần Thơ': ['Sóc Trăng', 'Hậu Giang'],
  'Vĩnh Long': ['Bến Tre', 'Trà Vinh'],
  'Đồng Tháp': ['Tiền Giang'],
  'Cà Mau': ['Bạc Liêu'],
  'An Giang': ['Kiên Giang'],
}

export const formerNames = (city: string) => merged[city] ?? []

/** Other ways to write a name. The API knows the same ones: `city_key` in its migrations. */
const aliases: Record<string, string> = {
  hcm: 'ho chi minh',
  tphcm: 'ho chi minh',
  hcmc: 'ho chi minh',
  'ho chi minh city': 'ho chi minh',
  'sai gon': 'ho chi minh',
  saigon: 'ho chi minh',
  sg: 'ho chi minh',
  hn: 'ha noi',
  hanoi: 'ha noi',
  'thua thien hue': 'hue',
}

/** Compares names whatever their accents, case and punctuation. */
export const placeKey = (text: string) =>
  text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('đ', 'd')
    .replaceAll(/[^a-z0-9]+/g, ' ')
    .trim()

function cityKey(text: string) {
  const key = placeKey(text).replace(/^(tinh|thanh pho|tp) /, '')
  return aliases[key] ?? key
}

const wardKey = (text: string) => placeKey(text).replace(/^(phuong|xa|dac khu|p|x) /, '')

/** The province or city that a text names, as `Units` spells it. */
export function findCity(units: Units, text: string) {
  const key = cityKey(text)
  return key ? Object.keys(units).find((city) => placeKey(city) === key) : undefined
}

const wordsOf = (text: string) => text.normalize('NFC').split(/[^\p{L}\p{M}]+/u)
const accentsOf = (text: string): ReadonlyArray<string> =>
  text.normalize('NFD').match(/\p{M}/gu) ?? []

/** Whether a text has accents that a name lacks: "Huệ" isn't "Huế". People do leave them out, as in "Hue". */
function hasOtherAccents(text: string, name: string) {
  // Without the "Tỉnh" or "Thành phố" before it.
  const written = wordsOf(text).slice(-wordsOf(name).length).join(' ')
  return accentsOf(written).some((accent) => !accentsOf(name).includes(accent))
}

/** Like `findCity`, but looks at accents too, and also knows a province by the name it had before the merger. */
export function findCityNow(units: Units, text: string) {
  const key = cityKey(text)
  return Object.keys(units).find((city) =>
    [city, ...formerNames(city)].some(
      (name) => placeKey(name) === key && !hasOtherAccents(text, name),
    ),
  )
}

/** A name alone can be of two wards, "Phường Tân An" and "Xã Tân An": then it's neither. */
function findWard(wards: ReadonlyArray<string>, text: string) {
  const exact = wards.find((ward) => placeKey(ward) === placeKey(text))
  if (exact) return exact
  const matches = wards.filter((ward) => wardKey(ward) === wardKey(text))
  return matches.length === 1 ? matches[0] : undefined
}

export interface Suggestion {
  /** What the field gets. */
  value: string
  detail?: string
}

/** How many suggestions a list has at most: more is no help. */
const LIMIT = 30

/** Names that start with the text come first. */
function search<T>(items: ReadonlyArray<T>, text: string, keys: (item: T) => Array<string>) {
  const start: Array<T> = []
  const inside: Array<T> = []
  for (const item of items) {
    const all = keys(item)
    if (all.some((key) => key.startsWith(text))) start.push(item)
    else if (all.some((key) => key.includes(` ${text}`))) inside.push(item)
  }
  return [...start, ...inside].slice(0, LIMIT)
}

export function suggestCities(units: Units, text: string): Array<Suggestion> {
  const all = Object.keys(units)
  const found = text.trim()
    ? search(all, cityKey(text), (city) => [city, ...formerNames(city)].map(placeKey))
    : all
  return found.map((city) => {
    const former = formerNames(city)
    return { value: city, detail: former.length > 0 ? `gồm ${former.join(', ')} cũ` : undefined }
  })
}

export interface WardSuggestion extends Suggestion {
  ward: string
  city: string
}

/** Of the chosen province. Without one, of all of them once there's something to go by. */
export function suggestWards(units: Units, city: string, text: string): Array<WardSuggestion> {
  const chosen = findCityNow(units, city)
  if (!chosen && placeKey(text).length < 2) return []
  const wards = (chosen ? [chosen] : Object.keys(units)).flatMap((name) =>
    units[name].map((ward) => ({
      value: chosen ? ward : `${ward}, ${name}`,
      ward,
      city: name,
    })),
  )
  if (!text.trim()) return wards.slice(0, LIMIT)
  return search(wards, wardKey(text), ({ ward }) => [wardKey(ward), placeKey(ward)])
}

const phonePattern = /(?<!\d)(?:\+?84[\s.-]?|0)\d(?:[\s.-]?\d){8}(?!\d)/
const labelPattern =
  /(^|[\n,;])\s*(?:họ và tên|họ tên|tên người nhận|người nhận|tên|số điện thoại|điện thoại|sđt|sdt|đt|địa chỉ nhận hàng|địa chỉ|đ\/c|đc)\s*[:-]\s*/giu
const addressWords =
  /(?:^|\s)(?:đường|phố|quận|huyện|phường|xã|thôn|ấp|khu|ngõ|ngách|hẻm|kiệt|thị trấn|thị xã|chung cư|tòa|toà|tỉnh|thành phố|công ty|chợ|trường|xóm|căn hộ|tầng|lô)(?:\s|$)/iu
const district = /^(quan|huyen|thi xa|q|h|tx) /
const wardWord = /^(phuong|xa|p|x)$/
/** What comes after one of these is no province, also when it's called like one: "Xa lộ Hà Nội". */
const placeWord = /^(phuong|xa|p|x|quan|huyen|q|h|duong|pho|lo)$/

/** Where the phone number was. A name is often next to it. */
const PHONE = '\0'

const isName = (text: string) =>
  /^[\p{L}\p{M}\s.]+$/u.test(text) && text.split(' ').length <= 5 && !addressWords.test(text)

export interface ParsedAddress {
  address: Partial<AddressForm> & Pick<AddressForm, 'address1' | 'ward' | 'city' | 'country'>
  /** What it couldn't find. */
  missing: Array<'phone' | 'name' | 'address1' | 'ward' | 'city'>
}

/**
 * Reads the message a customer sends with their name, phone number and address, in any
 * order. What it doesn't recognize, such as a district, stays in the first address line.
 */
export function parseAddress(units: Units, message: string): ParsedAddress {
  const text = message.normalize('NFC').replaceAll(/[^\S\n]+/g, ' ')
  const phone = text.match(phonePattern)?.[0].replaceAll(/[\s.-]/g, '')
  let parts = text
    .replace(phonePattern, `\n${PHONE}\n`)
    .replaceAll(labelPattern, '$1')
    .split(/[\n,;]|\s[-–]\s/)
    .map((part) =>
      part.replace(/(?:^|\s)(?:sđt|sdt|đt)\s*:?\s*$/iu, '').replace(/^[\s:.-]+|[\s:.-]+$/g, ''),
    )
    .filter((part) => part && !['vn', 'viet nam', 'vietnam'].includes(placeKey(part)))

  const at = parts.indexOf(PHONE)
  const nameAt = [0, at - 1, at + 1].find((index) => {
    const part = parts[index]
    if (!part || part === PHONE || !isName(part)) return false
    if (findCityNow(units, part)) return false
    return at !== -1 || part.includes(' ')
  })
  const name = nameAt === undefined ? undefined : parts[nameAt]
  parts = parts.filter((part, index) => index !== nameAt && part !== PHONE)

  const city = takeCity(units, parts)
  const ward = takeWard(city ? units[city] : [], parts)
  const words = name?.split(' ') ?? []
  const address = {
    ...(phone && { phone }),
    ...(name && { last_name: words.slice(0, -1).join(' '), first_name: words.at(-1) }),
    address1: parts.filter(Boolean).join(', '),
    ward: ward ?? '',
    city: city ?? '',
    country: 'VN',
  }
  const found = { phone, name, address1: address.address1, ward, city }
  return {
    address,
    missing: (['name', 'phone', 'address1', 'ward', 'city'] as const).filter((key) => !found[key]),
  }
}

/** Finds the province, and takes it out: a part of its own, the last one first, or else how the last part ends. */
function takeCity(units: Units, parts: Array<string>) {
  // Some write a postcode after it.
  const wordsAt = (index: number) => (parts[index] ?? '').replace(/ \d{5,6}$/, '').split(' ')
  const last = parts.length - 1
  for (let index = last; index >= 0; index--) {
    const city = findCityNow(units, wordsAt(index).join(' '))
    if (city) {
      parts[index] = ''
      return city
    }
  }
  const words = wordsAt(last)
  for (let start = 1; start < words.length; start++) {
    const city =
      !placeWord.test(placeKey(words[start - 1])) &&
      findCityNow(units, words.slice(start).join(' '))
    if (city) {
      parts[last] = words.slice(0, start).join(' ')
      return city
    }
  }
  return undefined
}

function takeWard(wards: ReadonlyArray<string>, parts: Array<string>) {
  // "12 Lê Lợi phường Sài Gòn": the word says where the name starts.
  for (let index = parts.length - 1; index >= 0; index--) {
    const words = parts[index].replaceAll(/(?<=^|\s)([PpXx])\.\s*/g, '$1 ').split(' ')
    for (let start = words.length - 2; start >= 0; start--) {
      if (!wardWord.test(placeKey(words[start]))) continue
      for (let end = words.length; end > start + 1; end--) {
        const ward = findWard(wards, words.slice(start, end).join(' '))
        if (ward) {
          parts[index] = [...words.slice(0, start), ...words.slice(end)].join(' ')
          return ward
        }
      }
    }
  }
  for (let index = parts.length - 1; index > 0; index--) {
    const ward = !district.test(placeKey(parts[index])) && findWard(wards, parts[index])
    if (ward) {
      parts[index] = ''
      return ward
    }
  }
  return undefined
}
