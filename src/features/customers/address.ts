import countries from '../../../api/internal/address/countries.json'
import { appConfig } from '../../config/app'
import { formatCountry } from '../../lib/format'
import { shopCountry } from '../../lib/region'
import { m } from '../../lib/text'

/*
 * What an address has in each country, by the file that the API checks addresses with. The API's
 * package `address` does the same in Go.
 */

export type Part = 'address1' | 'address2' | 'ward' | 'city' | 'state' | 'postcode'

interface Rules {
  /** The parts in the order that people write them, one line per line. */
  format: string
  /** The parts that every address has, besides the street. */
  required: ReadonlyArray<string>
  familyNameFirst?: boolean
  /** What a part is called there, such as `province` for the state. */
  labels?: Partial<Record<string, string>>
  postcode?: { pattern: string; example: string }
  /** What is stored, and another name if there is one: `['CA', 'California']`. */
  states?: ReadonlyArray<ReadonlyArray<string>>
}

const known: Partial<Record<string, Rules>> = countries
const rulesOf = (country: string): Rules => known[country] ?? countries['*']

/** By `labels` in the file. */
const labels: Partial<Record<string, string>> = {
  address1: m.address(),
  address2: m.customers_apartment_floor(),
  ward: m.customers_ward(),
  city: m.customers_city(),
  state: m.customers_state(),
  postcode: m.customers_postcode(),
  region: m.customers_state_or_province(),
  province: m.customers_province(),
  prefecture: m.customers_prefecture(),
  county: m.customers_county(),
  municipality: m.customers_city_or_district(),
  emirate: m.customers_emirate(),
  area: m.customers_area(),
  district: m.customers_district(),
  subdistrict: m.customers_ward(),
  barangay: 'Barangay',
  suburb: m.customers_suburb(),
  colonia: m.customers_neighborhood_colonia(),
  bairro: m.customers_neighborhood_bairro(),
  zip: m.customers_zip_code(),
  eircode: 'Eircode',
}

export function partLabel(country: string, part: Part) {
  if (country === 'VN' && part === 'city') return m.customers_province_or_city()
  return labels[rulesOf(country).labels?.[part] ?? part] ?? labels[part] ?? part
}

const placeholder = /\{(\w+)\}/g

/** The parts of an address there, in the order that people write them, without the lines for the street. */
export const placeParts = (country: string) =>
  [...rulesOf(country).format.matchAll(placeholder)]
    .map((found) => found[1] as Part)
    .filter((part) => part !== 'address1')

/** The parts that a parcel needs. In Vietnam it gets there without the ward too. */
export const requiredParts = (country: string): Array<Part> => [
  'address1',
  ...placeParts(country).filter(
    (part) => part !== 'ward' && rulesOf(country).required.includes(part),
  ),
]

export interface State {
  /** The way it's stored and printed: CA. */
  value: string
  /** What people read: California (CA). */
  label: string
  names: ReadonlyArray<string>
}

/** The states or provinces to choose from. Empty in a country without them. */
export const statesOf = (country: string): Array<State> =>
  (rulesOf(country).states ?? []).map((names) => ({
    value: names[0],
    label: names.length > 1 ? `${names[1]} (${names[0]})` : names[0],
    names,
  }))

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()

/** The state that someone means by CA, california or California (CA). */
export function findState(country: string, text: string) {
  const typed = fold(text)
  return statesOf(country).find(({ label, names }) =>
    [label, ...names].some((name) => fold(name) === typed),
  )
}

/** Those that start with the text first. */
export function suggestStates(country: string, text: string) {
  const states = statesOf(country)
  const typed = fold(text)
  const at = (test: (name: string) => boolean) =>
    states.filter(({ label, names }) => [label, ...names].some((name) => test(fold(name))))
  return typed
    ? [...new Set([...at((name) => name.startsWith(typed)), ...at((name) => name.includes(typed))])]
    : states
}

/** Whether it looks like a postal code there, however it's spaced. */
export function isPostcode(country: string, text: string) {
  const rule = rulesOf(country).postcode
  if (!rule) return true
  const code = text
    .normalize('NFKC')
    .toUpperCase()
    .replaceAll(/[^0-9A-Z]/g, '')
  // D-10115 is how some write a German code on a letter from abroad.
  const bare = rule.pattern.includes('A-Z') ? code : code.replace(/^[A-Z]{1,2}(?=\d)/, '')
  return new RegExp(`^(?:${rule.pattern})$`).test(bare)
}
export const postcodeExample = (country: string) => rulesOf(country).postcode?.example

/** The address the way people in its country write it, without the name and the country. */
export function postalLines(country: string, address: Partial<Record<Part, string>>) {
  return rulesOf(country)
    .format.split('\n')
    .flatMap((line) => {
      let written = ''
      let end = 0
      for (const [index, found] of [...line.matchAll(placeholder)].entries()) {
        const before = line.slice(end, found.index)
        const value = address[found[1] as Part]
        end = found.index + found[0].length
        // What the text before it would separate it from can be missing.
        if (value) written += written || index === 0 ? before + value : value
      }
      return [written, line.includes('{address1}') ? address.address2 : undefined]
    })
    .filter((line) => line !== undefined && line !== '')
}

export const familyNameFirst = (country = shopCountry()) =>
  rulesOf(country).familyNameFirst ?? false

interface PersonName {
  first?: string | null
  last?: string | null
}

/** A name in the order that people in the country say it. */
export const fullName = ({ first, last }: PersonName, country = shopCountry()) =>
  (familyNameFirst(country) ? [last, first] : [first, last]).filter(Boolean).join(' ')

/** What people type as one name. A single word is what they are called. */
export function splitName(name: string) {
  const words = name.trim().split(/\s+/)
  const [start, end] = [words.slice(0, -1).join(' '), words.at(-1) ?? '']
  return familyNameFirst() || !start ? { first: end, last: start } : { first: start, last: end }
}

/**
 * What orders are grouped by within the shop's country: its states or provinces, or else its cities.
 * Undefined in a country that is a city, like Singapore.
 */
export function shopPlaceLabel() {
  const country = shopCountry()
  if (country === 'VN') return m.province()
  const part = (['state', 'city'] as const).find((name) => placeParts(country).includes(name))
  return part && partLabel(country, part)
}

/** A place by the name that people know it by: California for CA. */
export const placeName = (place: string, country = shopCountry()) =>
  findState(country, place)?.names.at(-1) ?? place

const codes =
  'AC AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'

/** Every country, the shop's own first. */
export function countryOptions() {
  const shop = shopCountry()
  const options = codes.split(' ').map((value) => ({ value, label: formatCountry(value) }))
  return options.sort(
    (one, other) =>
      Number(other.value === shop) - Number(one.value === shop) ||
      one.label.localeCompare(other.label, appConfig.locale),
  )
}
