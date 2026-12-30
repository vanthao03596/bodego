import { storagePrefix } from '../../config/storage'

/** Large or small pictures, or rows with more about each. */
export const looks = ['large', 'small', 'list'] as const
export type Look = (typeof looks)[number]

const KEY = `${storagePrefix}.media-look`

/** What it was last time in this browser. */
export const rememberedLook = () =>
  looks.find((look) => look === localStorage.getItem(KEY)) ?? 'large'
export const rememberLook = (look: Look) => localStorage.setItem(KEY, look)

/** The least width of a picture and the space between two, in pixels. */
const sizes = { large: [152, 12], small: [88, 8] } as const

/** How the pictures fit in this width, and how high a row of them is. It's measured once it's there. */
export function layOut(look: Look, width: number) {
  if (look === 'list') return { columns: 1, height: 53 }
  const [least, gap] = sizes[look]
  const columns = Math.max(1, Math.floor((width + gap) / (least + gap)))
  const picture = (width - gap * (columns - 1)) / columns
  return { columns, height: Math.round(picture) + (look === 'large' ? 58 : 34) }
}
