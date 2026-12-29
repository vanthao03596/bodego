// The same file that the admin panel uses. Fetched, because some browsers never try a failed `import()` again.
import unitsUrl from '../../../src/features/customers/vietnam-units.json?url'

/** The provinces and cities with their wards. */
export type Units = Record<string, ReadonlyArray<string>>

export async function loadUnits(): Promise<Units> {
  const response = await fetch(unitsUrl)
  if (!response.ok) throw new Error(`The list of places answered ${response.status}`)
  return response.json()
}

/** Text without accents, so that "da nang" finds "Đà Nẵng". */
export const plain = (text: string) =>
  text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().replaceAll('đ', 'd')
