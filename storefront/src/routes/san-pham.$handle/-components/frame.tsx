import { ParaglideMessage } from '@inlang/paraglide-js-react'
import { Link } from '@tanstack/react-router'
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from '@ui-sdk/react/accordion'
import type { ReactNode } from 'react'

import { Bar } from '../../../components/bar'
import { CashIcon, SwapIcon, TruckIcon } from '../../../components/icons'
import { strong } from '../../../components/strong'
import { beforeStop } from '../../../lib/dates'
import { howLong, percentOff } from '../../../lib/format'
import { payBy } from '../../../lib/payment'
import { useDates, useMoney, useShop } from '../../../lib/use-shop'
import { m } from '../../../paraglide/messages'

export interface Price {
  now: number
  /** What it cost before. */
  before: number | null
  /** Whether another variant costs more. */
  from: boolean
}

interface FrameProps {
  /** Above everything, on wide screens. */
  category: ReactNode
  gallery: ReactNode
  title: ReactNode
  /** Undefined while it's on its way. */
  price?: Price
  options: ReactNode
  /** The button, which is at the bottom of a phone and below the options elsewhere. */
  buy: (className?: string) => ReactNode
  /** Why the shop didn't put it into the cart. */
  refusal?: string
  compare: ReactNode
  /** What the shop says about the product, in parts that fold. */
  about: ReactNode
  /** Below the product. */
  children?: ReactNode
}

/**
 * The page of a product, and the same page while the product is on its way. What every product has in
 * common is in here, so that it's there from the start and in the same place.
 */
export function Frame({
  category,
  gallery,
  title,
  price,
  options,
  buy,
  refusal,
  compare,
  about,
  children,
}: FrameProps) {
  const { shop } = useShop()
  const { arrival } = useDates()
  const { formatMoney, formatFee, formatDelivery } = useMoney()
  const way = shop.deliveries.at(0)
  const when = way && arrival(way)

  return (
    <>
      <main className="pb-10 md:pt-6 md:pb-16">
        {category && (
          <nav aria-label={m.product_breadcrumb()} className="shell mb-3 hidden text-sm md:block">
            {category}
          </nav>
        )}
        <div className="md:shell md:grid md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] md:items-start md:gap-10">
          {gallery}
          <div className="shell flex flex-col gap-6 pt-5 md:sticky md:top-24 md:px-0 md:pt-0">
            <div>
              <h1 className="text-[1.875rem] md:text-[clamp(1.875rem,3.1vw,2.625rem)]">{title}</h1>
              <p aria-live="polite" className="mt-2 flex flex-wrap items-baseline gap-x-2.5">
                <Amount price={price} />
              </p>
              {shop.taxAdded && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {m.product_tax_added({ name: shop.taxName })}
                </p>
              )}
            </div>
            {options}
            <div className="hidden gap-2 md:grid">
              {buy()}
              {refusal && <Alert>{refusal}</Alert>}
            </div>
            <div className="flex flex-wrap gap-2">{compare}</div>
            <ul className="flex flex-col gap-3 text-[0.9375rem]">
              {way && (
                <Fact icon={<TruckIcon width={20} height={20} />}>
                  {when ? (
                    <ParaglideMessage
                      message={m.product_arrival}
                      inputs={{ when: beforeStop(when) }}
                      markup={{ strong }}
                    />
                  ) : (
                    m.product_delivers()
                  )}{' '}
                  {m.product_fee({ fee: formatDelivery(way) })}
                </Fact>
              )}
              {shop.returnDays > 0 && (
                <Fact icon={<SwapIcon width={20} height={20} />}>
                  {m.promises_returns({ days: shop.returnDays })}
                </Fact>
              )}
              {shop.paymentMethods.length > 0 && (
                <Fact icon={<CashIcon width={20} height={20} />}>{payBy(shop.paymentMethods)}</Fact>
              )}
            </ul>
            <Accordion multiple defaultValue={['mo-ta', 'thong-so']} className="border-0">
              {about}
              <Fold value="giao-hang" title={m.product_delivery_and_returns()}>
                <div className="prose">
                  <ul>
                    {shop.deliveries.map((one) => (
                      <li key={one.name}>
                        {one.name}: {formatFee(one.price)}
                        {howLong(one) && `, ${howLong(one)}`}
                      </li>
                    ))}
                    {shop.returnDays > 0 && <li>{m.product_returns({ days: shop.returnDays })}</li>}
                  </ul>
                  <p>
                    <Link
                      to="/chinh-sach/$page"
                      params={{ page: 'doi-tra' }}
                      className="text-primary underline"
                    >
                      {m.product_how_to_return()}
                    </Link>
                  </p>
                </div>
              </Fold>
            </Accordion>
          </div>
        </div>
        {children}
      </main>
      <section
        aria-label={m.product_buy()}
        className="sticky bottom-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-background px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:hidden"
      >
        {/* Above the button: the bar grows upwards and the button stays under the thumb. */}
        {refusal && <Alert className="basis-full">{refusal}</Alert>}
        <p className="shrink-0 text-lg font-medium">
          {price ? formatMoney(price.now) : <Bar className="w-20" />}
        </p>
        {buy('min-w-40 flex-1')}
      </section>
    </>
  )
}

function Amount({ price }: { price?: Price }) {
  const { formatMoney } = useMoney()
  const { now, before, from } = price ?? {}
  return (
    <>
      <span className={`text-[1.375rem] font-medium ${before ? 'text-sale' : ''}`}>
        {from && <span className="text-base font-normal">{m.from()} </span>}
        {now === undefined ? <Bar className="w-28" /> : formatMoney(now)}
      </span>
      {now !== undefined && before && percentOff(now, before) > 0 && (
        <>
          <s className="text-muted-foreground">
            <span className="sr-only">{m.price_before()} </span>
            {formatMoney(before)}
          </s>
          <span className="text-sm font-medium text-sale">-{percentOff(now, before)}%</span>
        </>
      )}
    </>
  )
}

export const Alert = ({ className = '', children }: { className?: string; children: string }) => (
  <p role="alert" className={`text-sm font-medium text-sale ${className}`}>
    {children}
  </p>
)

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="shrink-0 text-primary">{icon}</span>
      <span>{children}</span>
    </li>
  )
}

export function Fold({
  value,
  title,
  children,
}: {
  value: string
  title: string
  children: ReactNode
}) {
  return (
    <AccordionItem value={value} className="border-0 border-t border-border">
      <AccordionHeader aria-level={2}>
        <AccordionTrigger className="min-h-13 text-base font-medium">{title}</AccordionTrigger>
      </AccordionHeader>
      <AccordionPanel>
        <div className="pb-4 text-base">{children}</div>
      </AccordionPanel>
    </AccordionItem>
  )
}
