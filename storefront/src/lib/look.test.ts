import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { colorTokens, contrast, luminance } from '../../../src/features/website/look'
import { lookStyles } from './look'
import type { Look } from './shop'

const start: Look = {
  logo: null,
  brandColor: '#2b3a63',
  groundColor: '#f3f1ec',
  fonts: 'modern',
  banners: [],
}

describe('The look that the shop chose', () => {
  it('leaves the theme alone until something is chosen', () => {
    expect(lookStyles(start)).toBe('')
    const theme = readFileSync('src/styles.css', 'utf8')
    expect(theme).toContain(`--ui-primary: ${start.brandColor};`)
    expect(theme).toContain(`--ui-background: ${start.groundColor};`)
    expect(lookStyles({ ...start, fonts: 'classic' })).toMatch(/^html:root\{.*'Lora'.*\}$/)
    expect(lookStyles({ ...start, fonts: 'classic' })).not.toContain('--ui-primary')
  })

  it('only sets tokens that the theme has', () => {
    const theme = readFileSync('src/styles.css', 'utf8')
    const styles = lookStyles({ ...start, brandColor: '#9a4526', fonts: 'soft' })
    for (const [name] of styles.matchAll(/--[a-z-]+(?=:)/g)) expect(theme).toContain(`  ${name}: `)
  })

  it('can be read in any color', () => {
    const steps = [0, 51, 102, 153, 204, 255]
    const hex = (...rgb: Array<number>) =>
      `#${rgb.map((one) => one.toString(16).padStart(2, '0')).join('')}`
    const all = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => hex(r, g, b))))
    for (const groundColor of all.filter((one) => luminance(one) >= 0.7)) {
      for (const brandColor of all) {
        const is = colorTokens({ brandColor, groundColor })
        const least = Math.min(
          contrast(is['--ui-primary'], is['--ui-primary-foreground']),
          contrast(is['--primary-text'], is['--tile']),
          contrast(is['--ui-muted-foreground'], is['--tile']),
          contrast(is['--ink'], is['--primary-subtle']),
          contrast(is['--ink'], is['--hero']),
        )
        expect(least, `${brandColor} on ${groundColor}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})
