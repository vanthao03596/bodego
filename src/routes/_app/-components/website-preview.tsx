import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import { useState } from 'react'
import type { CSSProperties } from 'react'

import { SearchIcon } from '../../../components/icons'
import { Card, CardHeader } from '../../../components/ui'
import { imageUrl } from '../../../features/products/model'
import { colorTokens, fontTokens } from '../../../features/website/look'
import type { BannerForm, WebsiteForm } from '../../../features/website/model'
import { m } from '../../../lib/text'

type Device = 'phone' | 'computer'

/** The top of the home page, small. Everything in it is in `em`: 1 is 16 pixels of the website. */
const widths: Record<Device, number> = { phone: 375 / 16, computer: 1440 / 16 }
const heading: CSSProperties = {
  fontFamily: 'var(--font-heading)',
  fontWeight: 'var(--heading-weight)',
  letterSpacing: '-0.02em',
}

/** What customers will see, before it's saved. `open` is the banner that is being edited. */
export function WebsitePreview({ look, open }: { look: WebsiteForm; open: number | null }) {
  const [device, setDevice] = useState<Device>('phone')
  const phone = device === 'phone'
  const visible = look.banners.filter((banner) => banner.visible)
  const edited = open === null ? undefined : look.banners.at(open)
  const banner = edited ?? visible.at(0)
  const place = banner && visible.indexOf(banner)
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={m.website_preview()}
        actions={
          <SegmentedControl
            aria-label={m.website_preview_on()}
            value={device}
            onValueChange={(next) => setDevice(next as Device)}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="phone">{m.website_preview_phone()}</SegmentedControlItem>
            <SegmentedControlItem value="computer">
              {m.website_preview_computer()}
            </SegmentedControlItem>
          </SegmentedControl>
        }
      />
      <div className="p-card">
        <div
          aria-hidden="true"
          className={`@container mx-auto overflow-hidden rounded-md border border-border-strong ${phone ? 'aspect-9/17 max-w-72' : 'aspect-4/3'}`}
        >
          <div
            className="min-h-full leading-normal"
            style={{
              ...colorTokens(look),
              ...fontTokens(look.fonts),
              fontSize: `calc(100cqw / ${widths[device]})`,
              fontFamily: 'var(--ui-font-sans)',
              color: 'var(--ink)',
              background: 'var(--ui-background)',
            }}
          >
            <p
              className="py-[0.5em] text-center"
              style={{ background: 'var(--ui-primary)', color: 'var(--ui-primary-foreground)' }}
            >
              {m.website_sample_offer()}
            </p>
            <div
              className={`grid items-center ${phone ? 'h-[3.5em] grid-cols-[5.5em_1fr_5.5em] px-[1em]' : 'h-[4.5em] grid-cols-[1fr_16em_1fr] px-[2.5em]'}`}
            >
              <span>{phone ? '☰' : m.categories()}</span>
              <span className="flex min-w-0 justify-center">
                {look.logoImageId ? (
                  <img
                    src={imageUrl(look.logoImageId)}
                    alt=""
                    className={`max-w-full object-contain ${phone ? 'h-[2.5em]' : 'h-[3.25em]'}`}
                  />
                ) : (
                  <span
                    className={phone ? 'text-[1.3125em]' : 'text-[1.625em]'}
                    style={{ ...heading, fontWeight: 600 }}
                  >
                    {m.website_sample_shop()}
                  </span>
                )}
              </span>
              <SearchIcon className="size-[1.4em] justify-self-end" />
            </div>
            <Banner banner={banner} phone={phone} />
            {visible.length > 1 && (
              <span className="flex justify-center gap-[0.75em] pt-[1em]">
                {visible.map((_, index) => (
                  <span
                    key={index}
                    className="h-[0.5em] rounded-full"
                    style={
                      index === place
                        ? { width: '1.25em', background: 'var(--primary-text)' }
                        : { width: '0.5em', background: 'var(--ui-input)' }
                    }
                  />
                ))}
              </span>
            )}
            <div
              className={`grid gap-[1em] pt-[1.75em] ${phone ? 'grid-cols-2 px-[1em]' : 'grid-cols-4 px-[2.5em]'}`}
            >
              {Array.from({ length: phone ? 2 : 4 }, (_, index) => (
                <span key={index} className="grid gap-[0.6em]">
                  <span
                    className="aspect-square rounded-[0.875em]"
                    style={{ background: 'var(--tile)' }}
                  />
                  <span className="text-[1.25em] leading-tight" style={heading}>
                    {m.category()}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{m.website_preview_hint()}</p>
      </div>
    </Card>
  )
}

/** Without one, the home page starts with a collection. */
function Banner({ banner, phone }: { banner: BannerForm | undefined; phone: boolean }) {
  const frame = `overflow-hidden rounded-[1.3em] ${phone ? 'mx-[0.5em]' : 'mx-[1em]'}`
  const image = phone ? (banner?.phoneImageId ?? banner?.imageId) : banner?.imageId
  if (banner?.layout === 'picture') {
    const whole = phone && !banner.phoneImageId
    return (
      <div
        className={`${frame} ${phone ? 'aspect-4/5' : 'aspect-12/5'}`}
        style={{ background: 'var(--tile)' }}
      >
        {image && (
          <img
            src={imageUrl(image)}
            alt=""
            className={`size-full ${whole ? 'object-contain' : 'object-cover'}`}
          />
        )}
      </div>
    )
  }
  const button = banner && banner.link !== 'none' && (banner.button || m.website_button_default())
  return (
    <div
      className={`${frame} flex ${phone ? 'min-h-[28em] flex-col' : 'aspect-12/5 flex-row-reverse'}`}
      style={{ background: 'var(--hero)' }}
    >
      <div
        className={`relative ${phone ? 'min-h-[14em] flex-1' : 'w-3/5'}`}
        style={{ background: 'var(--tile)' }}
      >
        {image && (
          <img src={imageUrl(image)} alt="" className="absolute inset-0 size-full object-cover" />
        )}
      </div>
      <div
        className={`flex flex-col items-start gap-[0.75em] ${phone ? 'p-[1.25em]' : 'w-2/5 justify-end p-[3em]'}`}
        style={
          phone
            ? { background: 'var(--ui-primary)', color: 'var(--ui-primary-foreground)' }
            : undefined
        }
      >
        <span
          className={`leading-[1.05] wrap-anywhere ${phone ? 'text-[2em]' : 'text-[3.5em]'}`}
          style={heading}
        >
          {banner ? banner.title || m.website_title() : m.collection()}
        </span>
        {banner?.body && (
          <span className={`whitespace-pre-line ${phone ? '' : 'text-[1.125em]'}`}>
            {banner.body}
          </span>
        )}
        {button !== false && (
          <span
            className="rounded-full px-[1.5em] py-[0.75em] font-medium"
            style={
              phone
                ? { background: 'var(--ui-background)', color: 'var(--ink)' }
                : { background: 'var(--ui-primary)', color: 'var(--ui-primary-foreground)' }
            }
          >
            {button ?? m.website_button_default()}
          </span>
        )}
      </div>
    </div>
  )
}
