import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { useState } from 'react'
import { useController } from 'react-hook-form'
import type { Control } from 'react-hook-form'

import { FormColorField } from '../../../components/color-field'
import { ErrorText } from '../../../components/form-fields'
import { FormSection } from '../../../components/record'
import { fontPairs, fontTokens, tooClose } from '../../../features/website/look'
import type { FontPair } from '../../../features/website/look'
import { fontPairLabels, palettes } from '../../../features/website/model'
import type { WebsiteForm, WebsiteInput } from '../../../features/website/model'
import { m } from '../../../lib/text'

type FormControl = Control<WebsiteForm, unknown, WebsiteInput>

const OWN = 'own'
/** Where the shop's own colors start, to go there from elsewhere. */
export const ownColorsId = `colors-${OWN}`
const grid = 'grid gap-2 sm:grid-cols-2 xl:grid-cols-3'
const tile =
  'flex cursor-pointer items-center gap-3 rounded-md border border-border-strong bg-surface p-3 text-sm font-medium has-data-checked:border-primary has-data-checked:bg-primary-subtle'

/** Ready pairs of colors, or two of the shop's own. The website mixes the others from them. */
export function ColorSection({ control }: { control: FormControl }) {
  const brand = useController({ control, name: 'brandColor' }).field
  const ground = useController({ control, name: 'groundColor' })
  const ready = palettes.findIndex(
    ({ brandColor, groundColor }) =>
      brandColor === brand.value && groundColor === ground.field.value,
  )
  /** Someone is mixing their own, even while they are the same as ready ones. */
  const [mixing, setMixing] = useState(false)
  const chosen = mixing || ready < 0 ? OWN : String(ready)
  return (
    <FormSection title={m.website_colors()} description={m.website_colors_hint()}>
      <RadioGroup
        aria-label={m.website_colors()}
        value={chosen}
        onValueChange={(next) => {
          setMixing(next === OWN)
          const palette = palettes[Number(next)]
          if (next === OWN || !palette) return
          brand.onChange(palette.brandColor)
          ground.field.onChange(palette.groundColor)
        }}
        className={grid}
      >
        {[
          ...palettes.map((palette, index) => ({ ...palette, value: String(index) })),
          {
            name: m.website_own_colors(),
            value: OWN,
            brandColor: brand.value,
            groundColor: ground.field.value,
          },
        ].map(({ name, value, brandColor, groundColor }) => (
          <label key={value} htmlFor={`colors-${value}`} className={tile}>
            <Radio id={`colors-${value}`} value={value}>
              <RadioIndicator />
            </Radio>
            <span
              aria-hidden="true"
              className="flex h-7 w-11 shrink-0 items-center justify-end rounded-sm border border-border-strong p-1"
              style={{ background: groundColor }}
            >
              <span className="h-full w-1/2 rounded-xs" style={{ background: brandColor }} />
            </span>
            {name}
          </label>
        ))}
      </RadioGroup>
      {chosen === OWN && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <FormColorField control={control} name="brandColor" label={m.website_brand_color()} />
            {/* Right away, because either of the two colors can mend it. */}
            {tooClose({ brandColor: brand.value, groundColor: ground.field.value }) && (
              <ErrorText>{m.website_brand_too_close()}</ErrorText>
            )}
          </div>
          <div className="grid content-start gap-1.5">
            <FormColorField control={control} name="groundColor" label={m.website_ground_color()} />
            <ErrorText>{ground.fieldState.error?.message}</ErrorText>
          </div>
        </div>
      )}
    </FormSection>
  )
}

export function FontSection({ control }: { control: FormControl }) {
  const { field } = useController({ control, name: 'fonts' })
  return (
    <FormSection title={m.website_fonts()}>
      <RadioGroup<FontPair>
        aria-label={m.website_fonts()}
        value={field.value}
        onValueChange={field.onChange}
        className={grid}
      >
        {fontPairs.map((pair) => {
          const tokens = fontTokens(pair)
          return (
            <label key={pair} htmlFor={`fonts-${pair}`} className={`${tile} items-start`}>
              <Radio id={`fonts-${pair}`} value={pair} className="mt-0.5">
                <RadioIndicator />
              </Radio>
              <span className="grid min-w-0 gap-1">
                {fontPairLabels[pair]}
                <span
                  className="text-xl leading-tight"
                  style={{
                    fontFamily: tokens['--font-heading'],
                    fontWeight: tokens['--heading-weight'],
                  }}
                >
                  {m.website_sample_title()}
                </span>
                <span
                  className="font-normal text-muted-foreground"
                  style={{ fontFamily: tokens['--ui-font-sans'] }}
                >
                  {m.website_sample_text()}
                </span>
              </span>
            </label>
          )
        })}
      </RadioGroup>
    </FormSection>
  )
}
