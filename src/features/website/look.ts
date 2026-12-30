/**
 * How the website's look comes from the two colors and the pair of fonts that staff choose. The website
 * uses this too, so that the preview here shows the same.
 */

export const fontPairs = ['modern', 'plain', 'classic', 'elegant', 'soft'] as const
export type FontPair = (typeof fontPairs)[number]

/** For headings and for text. All of them have Vietnamese letters. */
const families: Record<FontPair, { heading: string; text: string; weight: number }> = {
  modern: { heading: 'Wix Madefor Display', text: 'Be Vietnam Pro', weight: 500 },
  plain: { heading: 'Be Vietnam Pro', text: 'Be Vietnam Pro', weight: 500 },
  classic: { heading: 'Lora', text: 'Be Vietnam Pro', weight: 500 },
  elegant: { heading: 'Playfair Display', text: 'Be Vietnam Pro', weight: 500 },
  soft: { heading: 'Nunito', text: 'Nunito', weight: 700 },
}

export interface Colors {
  /** Buttons, bars and links. */
  brandColor: string
  /** Behind everything: a light one. */
  groundColor: string
}

const DARK = '#101010'

const channels = (hex: string) =>
  [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16))

/** `share` is how much of `other` goes into it, from 0 to 1. */
const mix = (color: string, other: string, share: number) => {
  const others = channels(other)
  const mixed = channels(color).map((one, i) => Math.round(one * (1 - share) + others[i] * share))
  return `#${mixed.map((one) => one.toString(16).padStart(2, '0')).join('')}`
}

/** The relative luminance of WCAG, from 0 to 1. The API refuses a ground below 0.7. */
export function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((channel) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(one: string, other: string) {
  const [dark, light] = [luminance(one), luminance(other)].toSorted((a, b) => a - b)
  return (light + 0.05) / (dark + 0.05)
}

/** Whether a button in the brand's color would be lost on the ground. The API refuses that too. */
export const tooClose = ({ brandColor, groundColor }: Colors) => {
  const ground = channels(groundColor)
  return channels(brandColor).every((one, i) => Math.abs(one - ground[i]) < 24)
}

/** The color itself, or as much darker as it takes to stand out on `ground`. */
function readable(color: string, ground: string, ratio: number) {
  for (let share = 0; share < 1; share += 0.05) {
    const darker = mix(color, DARK, share)
    if (contrast(darker, ground) >= ratio) return darker
  }
  return DARK
}

/** The tokens at the top of `storefront/src/styles.css` for other colors than the ones there. */
export function colorTokens({ brandColor, groundColor }: Colors) {
  const white = contrast(brandColor, '#ffffff')
  const ink = readable(mix(brandColor, DARK, 0.55), groundColor, 10)
  const tile = mix(groundColor, DARK, 0.07)
  return {
    '--ui-primary': brandColor,
    '--ui-primary-foreground': white >= 4.5 ? '#ffffff' : '#000000',
    // The quieter text on the brand's color. Where there's just enough contrast, it's like the rest.
    '--on-brand-muted': Math.max(white, 21 / white) >= 7 ? '80%' : '100%',
    '--primary-text': readable(brandColor, tile, 4.5),
    '--primary-subtle': mix(groundColor, brandColor, 0.12),
    '--band-image': 'none',
    '--hero': mix(groundColor, DARK, 0.12),
    '--ink': ink,
    '--tile': tile,
    '--ui-background': groundColor,
    '--ui-muted': mix(groundColor, DARK, 0.04),
    '--ui-muted-foreground': readable(mix(ink, groundColor, 0.3), tile, 4.5),
    '--ui-border': mix(groundColor, DARK, 0.13),
    '--ui-input': readable(mix(groundColor, DARK, 0.45), groundColor, 3.5),
  }
}

export function fontTokens(pair: FontPair) {
  const { heading, text, weight } = families[pair]
  return {
    '--ui-font-sans': `'${text}', ui-sans-serif, system-ui, sans-serif`,
    '--font-heading': `'${heading}', '${text}', ui-sans-serif, system-ui, sans-serif`,
    '--heading-weight': String(weight),
  }
}
