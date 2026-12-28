import type { Delivery, Shop } from '../lib/shop'
import type { Site } from '../server/env.server'
import { en } from './en'
import { vi } from './vi'

/** What the website says, in one language. */
export type Messages = typeof vi

/** The languages a shop can choose from. Its other texts are in `api/internal/text`. */
export const languages = { vi, en }
export type Language = keyof typeof languages

/** What the shop's terms go by. */
export interface About {
  shop: Shop
  site: Site
  formatMoney: (amount: number) => string
  /** For what may cost nothing. */
  formatFee: (amount: number) => string
  howLong: (way: Delivery) => string | undefined
  formatMinutes: (minutes: number) => string
}

const isLanguage = (code: string | undefined): code is Language =>
  code !== undefined && code in languages

const start = typeof document === 'undefined' ? undefined : document.documentElement.lang

/**
 * The language of this shop. One website is one shop, so everybody reads the same one: `speak`
 * changes it on the server when the shop does, and a browser finds it in the page.
 */
export let language: Language = isLanguage(start) ? start : 'vi'

/** The texts. Read them where they're shown: a constant would keep the language from the start. */
export let m: Messages = languages[language]

export function speak(next: Language) {
  language = next
  m = languages[next]
}
