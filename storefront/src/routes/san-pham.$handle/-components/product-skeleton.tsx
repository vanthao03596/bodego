import { Bar } from '../../../components/bar'
import { Button } from '../../../components/button'
import { CompareNext, CompareToggle } from '../../../components/compare'
import { lettersOf, optionValue } from '../../../lib/format'
import { foresee } from '../../../lib/glimpse'
import type { Glimpse } from '../../../lib/glimpse'
import { m } from '../../../paraglide/messages'
import { Fold, Frame } from './frame'
import { Gallery } from './gallery'
import { OptionPicker, textValues } from './option-picker'
import { Score } from './score'

interface ProductSkeletonProps {
  handle: string
  /** What the page before already showed of it. */
  known?: Glimpse
  /** The color to show, from the address. */
  color?: string
}

const nothing = { color: undefined, lacking: false, ids: [], several: true }

/**
 * The page of a product that is on its way. It shows what the customer just saw on the card, its
 * photo, name, price and colors, and keeps the place of the rest.
 */
export function ProductSkeleton({ handle, known, color: asked }: ProductSkeletonProps) {
  const { title = '', imageId = null, colors = [], colorOption, price } = known ?? {}
  const { color, lacking, ids, several } = known ? foresee(known, asked) : nothing
  const others = (known?.options ?? 0) - (colorOption ? 1 : 0)
  return (
    <div inert className="contents">
      <Frame
        category={<Bar className="w-16" />}
        gallery={
          known ? (
            <Gallery
              title={title}
              images={ids.map((id) => ({ id, alt: '' }))}
              several={several}
              note={
                color &&
                lacking &&
                m.card_no_photo({ what: optionValue(colorOption?.label ?? '', color.label) })
              }
            />
          ) : (
            <div className="mx-2 aspect-4/5 rounded-md bg-tile md:mx-0 md:aspect-square" />
          )
        }
        title={title || <Bar className="w-4/5" />}
        score={known?.reviewCount ? <Score {...known} /> : undefined}
        price={
          price === undefined
            ? undefined
            : { now: price, before: known?.compareAtPrice ?? null, from: known?.ranges ?? false }
        }
        options={
          (colorOption || others > 0) && (
            <div className="flex flex-col gap-6">
              {colorOption && (
                <OptionPicker
                  product={{
                    options: [{ name: colorOption.label, ...colorOption, values: colors }],
                    variants: colors.map((one, id) => ({
                      id,
                      optionValues: [one.name],
                      price: 0,
                      compareAtPrice: null,
                      imageIds: one.imageId ? [one.imageId] : [],
                      available: one.soldOut ? 0 : 1,
                    })),
                  }}
                  choices={[color?.name]}
                  index={0}
                  onPick={() => undefined}
                />
              )}
              {Array.from({ length: others }, (_, index) => (
                <Values key={index} />
              ))}
            </div>
          )
        }
        buy={(className) =>
          known?.soldOut ? (
            <Button disabled className={className}>
              {m.sold_out()}
            </Button>
          ) : (
            <Button className={className}>
              <Bar className="w-28" />
            </Button>
          )
        }
        compare={
          <>
            <CompareToggle
              product={{ handle, title, imageId }}
              className="flex-1 whitespace-nowrap"
            />
            <CompareNext slug={null} />
          </>
        }
        about={
          <Fold value="mo-ta" title={m.product_description()}>
            {['w-full', 'w-11/12', 'w-3/5'].map((width) => (
              <p key={width}>
                <Bar className={width} />
              </p>
            ))}
          </Fold>
        }
      />
    </div>
  )
}

/** An option that is still on its way, such as the sizes. */
function Values() {
  const sizes = Array.from({ length: 4 }, () => ({ label: 'XL' }))
  return (
    <div className="flex flex-col gap-2">
      <p>
        <Bar className="w-10" />
      </p>
      <div
        className={textValues}
        style={{ ...lettersOf(sizes, 14), maxWidth: `${sizes.length * 10.5}rem` }}
      >
        {sizes.map((_, index) => (
          <span
            key={index}
            className="flex min-h-control items-center justify-center rounded-md bg-tile"
          >
            <Bar className="w-5" />
          </span>
        ))}
      </div>
    </div>
  )
}
