/**
 * App-wide settings. Renaming the app or changing its locale starts here; the
 * sidebar and the home page are in `navigation.ts` next to this file.
 */
export const appConfig = {
  name: 'Quản trị cửa hàng',
  /** Prefix for every localStorage key the app writes, so two apps on one origin don't collide. */
  storagePrefix: 'shop-admin',
  /** The language of the panel. How numbers look depends on the shop's country: `src/lib/region.ts`. */
  locale: 'vi-VN',
} as const

/** Builds a document title: `pageTitle('Sửa', 'Nhân viên')` is "Sửa · Nhân viên · Quản trị cửa hàng". */
export function pageTitle(...parts: Array<string>) {
  return [...parts, appConfig.name].join(' · ')
}
