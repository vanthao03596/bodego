import { ParaglideMessage } from '@inlang/paraglide-js-react'
import { Link, createFileRoute, notFound, redirect } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { formatMinutes, howLong } from '../lib/format'
import { pageHead } from '../lib/head'
import { hasVietQR } from '../lib/payment'
import type { PaymentMethod } from '../lib/payment'
import { isPolicy, ownPolicy, policies } from '../lib/policies'
import type { Policy } from '../lib/policies'
import { useMoney, useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { getLocale } from '../paraglide/runtime'

const titleOf = (page: string) => (isPolicy(page) ? policies[page].title() : undefined)

export const Route = createFileRoute('/chinh-sach/$page')({
  loader: async ({ params: { page }, parentMatchPromise }) => {
    if (!isPolicy(page)) throw notFound()
    const { loaderData } = await parentMatchPromise
    const own = ownPolicy(loaderData?.shop.pages ?? [], page)
    if (own) {
      throw redirect({
        to: '/trang/$handle',
        params: { handle: own.handle },
        statusCode: 302,
        // Staff can hide theirs again.
        headers: { 'cache-control': 'no-store' },
      })
    }
  },
  head: ({ matches, params }) =>
    pageHead(matches, { title: titleOf(params.page), path: `/chinh-sach/${params.page}` }),
  component: PolicyPage,
})

/**
 * What they say comes from what the site does and from the settings. The shop still has to read them
 * before it opens. If it has rules of its own, staff write a page that takes the place of one of these.
 */
const texts: Record<Policy, () => ReactNode> = {
  'giao-hang': Delivery,
  'doi-tra': Returns,
  'thanh-toan': Payment,
  'bao-mat': Privacy,
  'dieu-kien': Terms,
}

function PolicyPage() {
  const { page } = Route.useParams()
  if (!isPolicy(page)) return null
  const Text = texts[page]
  return (
    <main className="shell flex max-w-3xl flex-col gap-5 pt-7 pb-14 md:pt-12">
      <h1 className="text-3xl">{titleOf(page)}</h1>
      <div className="prose">
        <Text />
      </div>
    </main>
  )
}

/** Sentences, one after the other. Leaves out the ones that don't go for this shop. */
const say = (...sentences: Array<string | false>) => sentences.filter(Boolean).join(' ')

function Delivery() {
  const { shop } = useShop()
  const { formatDelivery } = useMoney()
  return (
    <>
      <p>{m.policy_delivery_intro()}</p>
      <ul>
        {shop.deliveries.map((way) => {
          const [name, fee, days] = [way.name, formatDelivery(way), howLong(way)]
          return (
            <li key={name}>
              {days
                ? m.policy_delivery_way_days({ name, fee, days })
                : m.policy_delivery_way({ name, fee })}
            </li>
          )
        })}
      </ul>
      <p>{m.policy_delivery_note()}</p>
    </>
  )
}

function Returns() {
  const { returnDays: days, returnsOnline } = useShop().shop
  if (days === 0) return <p>{m.policy_returns_unfinished()}</p>
  return (
    <>
      <p>
        {m.policy_returns_days({ days })}{' '}
        {returnsOnline ? (
          <ParaglideMessage
            message={m.policy_returns_online}
            markup={{ link: ({ children }) => <Link to="/tra-cuu-don">{children}</Link> }}
          />
        ) : (
          m.policy_returns_contact()
        )}
      </p>
      <p>{m.policy_returns_refund()}</p>
    </>
  )
}

function Payment() {
  const { shop } = useShop()
  const cancelled =
    shop.payWithin > 0 && m.policy_payment_within({ time: formatMinutes(shop.payWithin) })
  const about: Record<PaymentMethod, string> = {
    cod: m.policy_payment_cod(),
    bank_transfer: say(
      hasVietQR(shop) ? m.policy_payment_code() : m.policy_payment_transfer(),
      m.policy_payment_transfer_first(),
      cancelled,
    ),
    online: say(m.policy_payment_online(), cancelled),
  }
  return (
    <ul>
      {shop.paymentMethods.map((way) => (
        <li key={way}>{about[way]}</li>
      ))}
    </ul>
  )
}

function Privacy() {
  const { shop, site } = useShop()
  const contact = new Intl.ListFormat(getLocale(), { type: 'disjunction' }).format(
    [site.phone, site.email].filter(Boolean),
  )
  return (
    <>
      <p>
        {say(
          shop.emails ? m.policy_privacy_keeps_email() : m.policy_privacy_keeps(),
          m.policy_privacy_uses(),
          shop.paymentMethods.includes('online') && m.policy_privacy_online(),
        )}
      </p>
      <p>{m.policy_privacy_cookie()}</p>
      <p>{contact ? m.policy_privacy_rights_at({ contact }) : m.policy_privacy_rights()}</p>
    </>
  )
}

function Terms() {
  const { taxName: name, taxIncluded, taxAdded } = useShop().shop
  return (
    <>
      <p>
        {say(
          m.policy_terms_order(),
          taxIncluded && m.policy_terms_tax_included({ name }),
          taxAdded && m.policy_terms_tax_added({ name }),
          m.policy_terms_total(),
        )}
      </p>
      <p>{m.policy_terms_changes()}</p>
    </>
  )
}
