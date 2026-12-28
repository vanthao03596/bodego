import type { AddressForm, Details } from './shop'

/** The parts of an address that a form asks for. */
export type Part = 'address1' | 'address2' | 'ward' | 'city' | 'state' | 'postcode'

export interface AddressField {
  name: Part
  label: string
  optional: boolean
  /** What a browser fills in by itself. */
  autoComplete: string
  /** A phone shows the keyboard with numbers. */
  digits: boolean
  /** To choose from. */
  options: ReadonlyArray<State>
  /** Beside the field before or after it, on a wide screen. */
  narrow: boolean
}

export interface State {
  /** The way it's stored and printed: CA. */
  value: string
  /** What people read: California (CA). */
  label: string
  names: ReadonlyArray<string>
}

/** By `labels` in `api/internal/address/countries.json`. */
const labels: Record<string, string> = {
  address1: 'Số nhà, tên đường',
  address2: 'Căn hộ, tầng',
  ward: 'Phường, xã',
  city: 'Thành phố',
  state: 'Bang',
  postcode: 'Mã bưu chính',
  province: 'Tỉnh',
  prefecture: 'Tỉnh',
  county: 'Hạt',
  municipality: 'Thành phố, huyện',
  emirate: 'Tiểu vương quốc',
  area: 'Khu vực',
  district: 'Quận, huyện',
  subdistrict: 'Phường, xã',
  barangay: 'Barangay',
  suburb: 'Khu vực',
  colonia: 'Khu dân cư (colonia)',
  bairro: 'Khu phố (bairro)',
  zip: 'Mã ZIP',
  eircode: 'Eircode',
}

const autoComplete: Record<Part, string> = {
  address1: 'address-line1',
  address2: 'address-line2',
  ward: 'address-level3',
  city: 'address-level2',
  state: 'address-level1',
  postcode: 'postal-code',
}

/** What to ask for in a country, in the order people there write it. */
export function addressFields({ rules }: AddressForm): Array<AddressField> {
  const parts = [...rules.format.matchAll(/\{(\w+)\}/g)].map((found) => found[1] as Part)
  parts.splice(parts.indexOf('address1') + 1, 0, 'address2')
  const fields = parts.map((name) => ({
    name,
    label: labels[rules.labels[name]] ?? labels[name],
    optional: name !== 'address1' && !rules.required.includes(name),
    autoComplete: autoComplete[name],
    digits: name === 'postcode' && !rules.postcode?.pattern.includes('A-Z'),
    options: name === 'state' ? rules.states.map(toState) : [],
    narrow: false,
  }))
  // The street has a row of its own. The others go two by two, from the last one back.
  for (let i = fields.length - 1; i > 0; i--) {
    if ([fields[i], fields[i - 1]].some(({ name }) => name.startsWith('address'))) continue
    fields[i].narrow = fields[i - 1].narrow = true
    i--
  }
  return fields
}

/** What people know it by comes first: California (CA), Tokyo (東京都). */
const toState = (names: Array<string>): State => ({
  value: names[0],
  label: names.length > 1 ? `${names[1]} (${names[0]})` : names[0],
  names,
})

/** The state that someone means by CA, california or California (CA). */
export function findState(options: ReadonlyArray<State>, text: string) {
  const typed = text.trim().toLowerCase()
  return options.find(({ label, names }) =>
    [label, ...names].some((name) => name.toLowerCase() === typed),
  )
}

/** What's missing or can't be chosen. The API checks what's typed. */
export function addressProblem(field: AddressField, details: Pick<Details, Part>) {
  const text = details[field.name].trim()
  if (field.name === 'address1') return text ? undefined : 'Nhập số nhà và tên đường.'
  if (!text) {
    if (field.optional) return undefined
    return `${field.options.length > 0 ? 'Chọn' : 'Nhập'} ${lowerFirst(field.label)}.`
  }
  if (field.options.length > 0 && !findState(field.options, text)) {
    return `Chọn ${lowerFirst(field.label)} có trong danh sách.`
  }
  return undefined
}

const lowerFirst = (text: string) => text[0].toLowerCase() + text.slice(1)
