import { language, m } from '../lib/text'

/**
 * App-wide settings. Renaming the app starts here; the sidebar and the home page are in
 * `navigation.ts` next to this file.
 */
export const appConfig = {
  get name() {
    return m.shop_admin()
  },
  /** Of the words that the browser writes itself. How numbers look depends on the shop's country: `src/lib/region.ts`. */
  get locale() {
    return { vi: 'vi-VN', en: 'en-GB' }[language]
  },
} as const

/** Builds a document title: `pageTitle('Sửa', 'Nhân viên')` is "Sửa · Nhân viên · Quản trị cửa hàng". */
export function pageTitle(...parts: Array<string>) {
  return [...parts, appConfig.name].join(' · ')
}
