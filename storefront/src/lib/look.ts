import { colorTokens, fontTokens } from '../../../src/features/website/look'
import type { Look } from './shop'

/** What a new shop has. The theme at the top of `styles.css` was made for it by hand. */
const START = { brandColor: '#2b3a63', groundColor: '#f3f1ec', fonts: 'modern' }

/** What the shop changed about the theme, as a stylesheet. Empty if nothing. */
export function lookStyles({ brandColor, groundColor, fonts }: Look) {
  const sameColors = brandColor === START.brandColor && groundColor === START.groundColor
  const tokens = {
    ...(sameColors ? {} : colorTokens({ brandColor, groundColor })),
    ...(fonts === START.fonts ? {} : fontTokens(fonts)),
  }
  const lines = Object.entries(tokens).map(([name, value]) => `${name}:${value}`)
  // More specific than the theme's `:root`, whichever comes first.
  return lines.length > 0 ? `html:root{${lines.join(';')}}` : ''
}
