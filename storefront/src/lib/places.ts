/** The provinces and cities with their wards, the same file that the admin panel uses. */
export type Units = Record<string, ReadonlyArray<string>>

export const loadUnits = async (): Promise<Units> =>
  (await import('../../../src/features/customers/vietnam-units.json')).default

/** Text without accents, so that "da nang" finds "Đà Nẵng". */
export const plain = (text: string) =>
  text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().replaceAll('đ', 'd')
