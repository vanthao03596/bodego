import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { useState } from 'react'

import { ColorField } from '../../../components/color-field'
import { ErrorText } from '../../../components/form-fields'
import type { WebsiteEditor } from '../../../features/website/editor'
import { fontPairs, fontTokens, luminance, tooClose } from '../../../features/website/look'
import type { FontPair } from '../../../features/website/look'
import { LIGHT_ENOUGH, fontPairLabels, palettes } from '../../../features/website/model'
import type { WebsiteForm } from '../../../features/website/model'
import { m } from '../../../lib/text'
import { WebsiteImageField } from './website-image'

const OWN = 'own'
const tile =
  'flex cursor-pointer items-center gap-3 rounded-md border border-border-strong bg-surface p-2.5 text-sm font-medium has-data-checked:border-primary has-data-checked:bg-primary-subtle has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring'

/** The logo, colors and fonts of the whole website, not only of its home page. */
export function LookSettings({
  look,
  onChange,
  onUploading,
  readOnly,
}: {
  look: Omit<WebsiteForm, 'blocks'>
  onChange: WebsiteEditor['setLook']
  onUploading: (uploading: boolean) => void
  readOnly: boolean
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 p-4">
      <WebsiteImageField
        label={m.website_logo()}
        hint={m.website_logo_hint()}
        value={look.logoImageId}
        onValueChange={(logoImageId) => onChange({ logoImageId })}
        onUploading={onUploading}
        readOnly={readOnly}
        disabled={readOnly}
        background={look.groundColor}
        className="h-24 w-full"
      />
      <Colors look={look} onChange={onChange} readOnly={readOnly} />
      <section className="grid gap-2.5">
        <h2 className="text-sm font-semibold">{m.website_fonts()}</h2>
        <RadioGroup<FontPair>
          aria-label={m.website_fonts()}
          value={look.fonts}
          onValueChange={(fonts) => fonts && onChange({ fonts })}
          disabled={readOnly}
          className="grid gap-2"
        >
          {fontPairs.map((pair) => {
            const tokens = fontTokens(pair)
            return (
              <label key={pair} htmlFor={`fonts-${pair}`} className={`${tile} justify-between`}>
                <Radio id={`fonts-${pair}`} value={pair} className="sr-only">
                  <RadioIndicator />
                </Radio>
                {fontPairLabels[pair]}
                <span
                  className="truncate text-lg leading-tight"
                  style={{
                    fontFamily: tokens['--font-heading'],
                    fontWeight: tokens['--heading-weight'],
                  }}
                >
                  {m.website_sample_title()}
                </span>
              </label>
            )
          })}
        </RadioGroup>
      </section>
    </div>
  )
}

/** Ready pairs of colors, or two of the shop's own. The website mixes the others from them. */
function Colors({
  look,
  onChange,
  readOnly,
}: Pick<Parameters<typeof LookSettings>[0], 'look' | 'onChange' | 'readOnly'>) {
  const { brandColor, groundColor } = look
  const ready = palettes.findIndex(
    (palette) => palette.brandColor === brandColor && palette.groundColor === groundColor,
  )
  /** Someone is mixing their own, even while they are the same as ready ones. */
  const [mixing, setMixing] = useState(false)
  const chosen = mixing || ready < 0 ? OWN : String(ready)
  return (
    <section className="grid gap-2.5">
      <h2 className="text-sm font-semibold">{m.website_colors()}</h2>
      <RadioGroup
        aria-label={m.website_colors()}
        value={chosen}
        onValueChange={(next) => {
          setMixing(next === OWN)
          const palette = palettes[Number(next)]
          if (next === OWN || !palette) return
          onChange({ brandColor: palette.brandColor, groundColor: palette.groundColor })
        }}
        disabled={readOnly}
        className="grid grid-cols-2 gap-2"
      >
        {[
          ...palettes.map((palette, index) => ({ ...palette, value: String(index) })),
          { name: m.website_own_colors(), value: OWN, brandColor, groundColor },
        ].map(({ name, value, ...colors }) => (
          <label key={value} htmlFor={`colors-${value}`} className={tile}>
            <Radio id={`colors-${value}`} value={value} className="sr-only">
              <RadioIndicator />
            </Radio>
            <span
              aria-hidden="true"
              className="flex h-7 w-10 shrink-0 items-center justify-end rounded-sm border border-border-strong p-1"
              style={{ background: colors.groundColor }}
            >
              <span className="h-full w-1/2 rounded-xs" style={{ background: colors.brandColor }} />
            </span>
            <span className="min-w-0 truncate">{name}</span>
          </label>
        ))}
      </RadioGroup>
      {chosen === OWN && !readOnly && (
        <div className="grid gap-4 pt-2">
          <ColorField
            label={m.website_brand_color()}
            value={brandColor}
            onValueChange={(next) => onChange({ brandColor: next }, 'brandColor')}
          />
          {tooClose(look) && <ErrorText>{m.website_brand_too_close()}</ErrorText>}
          <ColorField
            label={m.website_ground_color()}
            value={groundColor}
            onValueChange={(next) => onChange({ groundColor: next }, 'groundColor')}
          />
          {luminance(groundColor) < LIGHT_ENOUGH && (
            <ErrorText>{m.website_ground_too_dark()}</ErrorText>
          )}
        </div>
      )}
    </section>
  )
}
