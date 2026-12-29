import { storagePrefix } from '../config/storage'
import { locales, overwriteGetLocale, toLocale } from '../paraglide/runtime'
import type { Locale } from '../paraglide/runtime'

/*
 * What the panel says: `m.saved_name({ name })`, from `messages/*.json`. Import `m` from here and
 * not from Paraglide's own files: this one finds the language first, and many texts are constants
 * that ask for it as soon as their file is imported.
 */
export { m } from '../paraglide/messages'

export const languages = locales
export type Language = Locale

const KEY = `${storagePrefix}.language`

/** What the panel was last read in on this device. The page starts in it, before anyone is known. */
export function rememberedLanguage() {
  try {
    return toLocale(localStorage.getItem(KEY))
  } catch {
    return undefined
  }
}

/** What the panel is in. It stays the same until the page is loaded again, whatever other tabs do. */
export const language: Language = rememberedLanguage() ?? 'vi'
overwriteGetLocale(() => language)

/** Remembers the language, and loads the page again if it's in another one. Never resolves then. */
export async function readIn(next: Language) {
  try {
    localStorage.setItem(KEY, next)
  } catch {
    return
  }
  if (next === language) return
  window.location.reload()
  await new Promise(() => {})
}

/** The same for what the API says at the start of a page, unless the page tried it in vain. */
export async function startIn(next: Language) {
  if (rememberedLanguage() !== next) await readIn(next)
}

/** A message that is the same every time. */
export type PlainMessage = (values?: object, options?: { locale?: Language }) => string

/** How a message is written in each language, to read files that people made in another one. */
export const inEveryLanguage = (message: PlainMessage) =>
  languages.map((locale) => message({}, { locale }))

/** Something for each language. */
export const forEachLanguage = <T>(make: (one: Language) => T) =>
  Object.fromEntries(languages.map((one) => [one, make(one)])) as Record<Language, T>

/** What something is called inside of a sentence, for so many of it: "order" or "orders". */
export type Noun = (values: { count: number }) => string
