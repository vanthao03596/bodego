import { m } from '../paraglide/messages'
import { withinSentence } from './format'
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
const labels: Record<string, () => string> = {
  address1: m.address_labels_address1,
  address2: m.address_labels_address2,
  ward: m.address_labels_ward,
  city: m.address_labels_city,
  state: m.address_labels_state,
  postcode: m.address_labels_postcode,
  province: m.address_labels_province,
  prefecture: m.address_labels_prefecture,
  county: m.address_labels_county,
  municipality: m.address_labels_municipality,
  emirate: m.address_labels_emirate,
  area: m.address_labels_area,
  district: m.address_labels_district,
  subdistrict: m.address_labels_subdistrict,
  barangay: m.address_labels_barangay,
  suburb: m.address_labels_suburb,
  colonia: m.address_labels_colonia,
  bairro: m.address_labels_bairro,
  zip: m.address_labels_zip,
  eircode: m.address_labels_eircode,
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
    label: (labels[rules.labels[name]] ?? labels[name])(),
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
  const label = withinSentence(field.label)
  if (field.name === 'address1') return text ? undefined : m.address_street_missing()
  if (!text) {
    if (field.optional) return undefined
    return field.options.length > 0 ? m.address_choose({ label }) : m.address_enter({ label })
  }
  if (field.options.length > 0 && !findState(field.options, text)) {
    return m.address_choose_from_list({ label })
  }
  return undefined
}
