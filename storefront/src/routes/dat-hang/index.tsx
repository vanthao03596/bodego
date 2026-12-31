import { ParaglideMessage } from '@inlang/paraglide-js-react'
import { Link, createFileRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { Textarea } from '@ui-sdk/react/textarea'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { Button, ButtonLink, iconLook } from '../../components/button'
import { Totals, worksOut } from '../../components/cart-drawer'
import { useCart } from '../../components/cart-provider'
import { ShopName } from '../../components/header'
import { BackIcon } from '../../components/icons'
import { Photo } from '../../components/photo'
import { PolicyLink } from '../../components/policy-link'
import { Message } from '../../components/problem-page'
import { addressFields, addressProblem, findState } from '../../lib/address'
import type { AddressField, Part } from '../../lib/address'
import { emailProblem, phoneProblem } from '../../lib/format'
import { gently } from '../../lib/motion'
import { pageHead } from '../../lib/head'
import { sameQuantities, withAsked } from '../../lib/line-changes'
import type { Asked } from '../../lib/line-changes'
import { hasVietQR } from '../../lib/payment'
import type { PaymentMethod } from '../../lib/payment'
import { detailsSchema } from '../../lib/shop'
import type { Cart, Details } from '../../lib/shop'
import { useDates, useMoney, useShop } from '../../lib/use-shop'
import { m } from '../../paraglide/messages'
import { placeOrder, takeUnseenOrder } from '../../shop/cart.functions'
import { openPayment } from '../../shop/orders.functions'
import { getAddressForm } from '../../shop/shop.functions'
import { AddressFields } from './-components/address-fields'
import { CodeForm } from './-components/code-form'
import { PlaceFields } from './-components/place-fields'
import { Optional, TextField } from './-components/text-field'

export const Route = createFileRoute('/dat-hang/')({
  // Only for a page load: inside the app the cart is known.
  beforeLoad: async () => {
    const id = import.meta.env.SSR ? await takeUnseenOrder() : null
    if (id) throw redirect({ to: '/don-hang/$id', params: { id } })
  },
  loader: () => getAddressForm(),
  head: ({ matches }) =>
    pageHead(matches, { title: m.checkout_title(), path: '/dat-hang', hidden: true }),
  component: CheckoutPage,
})

function CheckoutPage() {
  const { cart } = useCart()
  const { shop, site } = useShop()
  // Stays while the page moves on to the order, when the cart is already gone.
  const [last, setLast] = useState(cart)
  if (cart && cart !== last) setLast(cart)
  const shown = cart ?? last
  return (
    <>
      <header className="border-b border-border pt-[env(safe-area-inset-top,0px)]">
        <div className="shell grid h-14 grid-cols-[2.75rem_1fr_2.75rem] items-center md:h-[4.5rem]">
          <Link to="/san-pham" aria-label={m.checkout_back()} className={`${iconLook} -ml-2.5`}>
            <BackIcon />
          </Link>
          <ShopName shop={shop} site={site} />
        </div>
      </header>
      {shown && shown.lines.length > 0 ? (
        <Checkout cart={shown} />
      ) : (
        <Message title={m.checkout_empty()} text={m.checkout_empty_hint()}>
          <ButtonLink to="/san-pham">{m.see_products()}</ButtonLink>
        </Message>
      )}
    </>
  )
}

type Name = 'name' | 'phone' | 'email' | Part

/** How much the server takes. */
const longest = (name: Name | 'note') => detailsSchema.shape[name].maxLength ?? undefined

interface Refused {
  message: string
  about: string
}

const waysToPay = {
  cod: { title: m.ways_cod_title, hint: m.ways_cod_hint },
  code: { title: m.ways_code_title, hint: m.ways_code_hint },
  bank_transfer: { title: m.ways_bank_transfer_title, hint: m.ways_bank_transfer_hint },
  online: { title: m.ways_online_title, hint: m.ways_online_hint },
}

/** What people type, and don't choose from a list. */
const typedNames = ['name', 'phone', 'email', 'address1', 'address2', 'postcode', 'note'] as const

/** In Vietnam the province and the ward come first: they are chosen, and the street is in them. */
const vietnam: ReadonlyArray<Part> = ['city', 'ward', 'address1']

function check(details: Details, country: string, fields: ReadonlyArray<AddressField>) {
  const found: Partial<Record<Name, string>> = {
    name: details.name.trim() ? undefined : m.checkout_name_missing(),
    phone: phoneProblem(details.phone, country),
    email: emailProblem(details.email),
  }
  for (const field of fields) found[field.name] = addressProblem(field, details)
  if (country === 'VN') {
    found.city = details.city ? undefined : m.address_province_missing()
    found.ward = details.ward ? undefined : m.address_ward_missing()
  }
  return found
}

function Checkout({ cart }: { cart: Cart }) {
  const { site, shop } = useShop()
  const { arrival } = useDates()
  const { formatMoney, formatFee } = useMoney()
  const { asked, save, settle, refresh, clear, busy, notice, setOpen } = useCart()
  const navigate = useNavigate()
  const router = useRouter()
  const form = useRef<HTMLFormElement>(null)
  const alert = useRef<HTMLDivElement>(null)
  const send = useRef<HTMLButtonElement>(null)
  const address = Route.useLoaderData()
  const fields = useMemo(() => addressFields(address), [address])
  const states = fields.find((field) => field.name === 'state')?.options ?? []
  /** As typed: the state is California (CA) here and CA in the cart. */
  const [details, setDetails] = useState(() => ({
    ...cart.details,
    state: findState(states, cart.details.state)?.label ?? cart.details.state,
  }))
  /** What was tapped, which shows and is sent before the shop has answered. */
  const [way, setWay] = useState(cart.shippingId)
  const [chosen, choose] = useState<PaymentMethod>()
  /** Fields that the customer has left, so that nobody is corrected while typing. */
  const [left, setLeft] = useState<ReadonlySet<Name>>(new Set())
  /** What the shop says about a value, for as long as the field has it. */
  const [refused, setRefused] = useState<Partial<Record<string, Refused>>>({})
  const [problem, setProblem] = useState<string>()

  const methods = shop.paymentMethods
  const payment = methods.find((method) => method === chosen) ?? methods.at(0)

  const lines = withAsked(cart.lines, asked)
  const shippingId = cart.shipping.some((one) => one.id === way) ? way : cart.shippingId
  const toSend = (change: Partial<Details>): Details => {
    const all = { ...details, shippingId, ...change }
    return { ...all, state: findState(states, all.state)?.value ?? all.state }
  }
  const order: ReadonlyArray<Name> = [
    'name',
    'phone',
    'email',
    ...(address.country === 'VN' ? vietnam : fields.map((field) => field.name)),
  ]
  const found = check(toSend({}), address.country, fields)
  const errorOf = (name: Name) => {
    if (!left.has(name)) return undefined
    const said = refused[name]
    return found[name] ?? (said?.about === details[name] ? said.message : undefined)
  }
  const leave = (name: Name) => setLeft((names) => new Set(names).add(name))
  const set = (change: Partial<typeof details>) => setDetails((now) => ({ ...now, ...change }))
  const refuse = (problems: Cart['problems'], typed: typeof details) =>
    setRefused(
      Object.fromEntries(
        problems.map(({ field, message }) => [field, { message, about: typed[field as Name] }]),
      ),
    )
  const keep = async (change: Partial<Details>) =>
    refuse(await save(toSend(change)), { ...details, ...change })
  /** For a field that the customer types in. */
  const typedIn = (name: Name) => ({
    name,
    error: errorOf(name),
    value: details[name],
    maxLength: longest(name),
    onChange: (event: { target: { value: string } }) => set({ [name]: event.target.value }),
    onBlur: () => {
      if (details[name]) leave(name)
      void keep({})
    },
  })

  // On a slow connection people type, and browsers fill in, before the page listens.
  useLayoutEffect(() => {
    const typed = (name: string) =>
      form.current?.querySelector<HTMLInputElement>(`[data-name="${name}"] :is(input, textarea)`)
        ?.value
    setDetails((now) => {
      const next = { ...now }
      for (const name of typedNames) next[name] = typed(name) || now[name]
      return next
    })
  }, [])

  useEffect(() => {
    if (problem) alert.current?.scrollIntoView({ block: 'center', behavior: gently() })
  }, [problem])

  const focus = (name: Name) =>
    form.current?.querySelector<HTMLElement>(`[data-name="${name}"] input`)?.focus()

  const submit = async () => {
    setLeft(new Set(order))
    setProblem(undefined)
    const wrong = order.find((name) => found[name])
    if (wrong) return focus(wrong)
    if (!payment) return
    try {
      const now = await settle()
      // Something was still being worked out. Nobody orders for a total they haven't seen.
      if (now && now.total !== cart.total) {
        setProblem(m.checkout_total_changed({ total: formatMoney(now.total) }))
        return
      }
      // The shop refused a quantity, which can leave the total as it was.
      if (now && !sameQuantities(lines, now.lines)) {
        setProblem(m.checkout_quantity_changed())
        return
      }
      const result = await placeOrder({
        data: { details: toSend({}), paymentMethod: payment, total: cart.total },
      })
      if (result.ok) {
        // Going back from the payment page leads to the order, which can be paid from there too.
        await navigate({ to: '/don-hang/$id', params: { id: result.value }, replace: true })
        clear()
        if (payment === 'online') {
          const page = await openPayment({ data: { id: result.value } })
          if (page.ok) window.location.assign(page.value)
        }
        return
      }
      const field = order.find((name) => name === result.field)
      if (field) {
        refuse([{ field, message: result.message }], details)
        focus(field)
        return
      }
      setProblem(result.message)
      // The price, the stock or the ways to pay changed: show what they are now.
      if (result.status < 500) await Promise.all([refresh(), router.invalidate()])
    } catch {
      setProblem(m.checkout_offline())
    }
  }

  const ready = cart.inStock && (cart.shippingId !== 0 || !cart.needsShipping) && payment
  const changing = asked.size > 0 || undefined
  const items = <Items cart={cart} asked={asked} />
  return (
    <>
      <Collapsible className="border-b border-border bg-tile md:hidden">
        <CollapsibleTrigger className="flex min-h-14 w-full items-center gap-2 border-0 bg-transparent px-4 text-base font-medium">
          {m.checkout_see_order({ count: lines.reduce((sum, line) => sum + line.quantity, 0) })}
          <span
            className={`order-last ml-auto shrink-0 text-lg whitespace-nowrap ${worksOut}`}
            data-busy={changing}
          >
            {formatMoney(cart.total)}
          </span>
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="px-4 pb-5">{items}</div>
        </CollapsiblePanel>
      </Collapsible>
      <main className="shell grid max-w-6xl pt-6 pb-10 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:gap-14 md:pt-10">
        <form
          ref={form}
          noValidate
          className="flex min-w-0 flex-col gap-8"
          onSubmit={(event) => {
            event.preventDefault()
            send.current?.click()
          }}
        >
          <h1 className="text-3xl">{m.checkout_title()}</h1>
          {notice && (
            <p role="status" className="rounded-md bg-tile p-4">
              {notice}
            </p>
          )}
          <Step title={m.checkout_recipient()}>
            <TextField {...typedIn('name')} label={m.checkout_name()} autoComplete="name" />
            <TextField
              {...typedIn('phone')}
              label={m.checkout_phone()}
              type="tel"
              autoComplete="tel"
            />
            {shop.emails && (
              <TextField
                {...typedIn('email')}
                label={m.checkout_email()}
                optional
                hint={m.checkout_email_hint()}
                type="email"
                autoComplete="email"
              />
            )}
          </Step>
          <Step title={m.checkout_address()}>
            {address.country === 'VN' ? (
              <>
                <PlaceFields
                  city={details.city}
                  ward={details.ward}
                  cityError={errorOf('city')}
                  wardError={errorOf('ward')}
                  onChange={(change) => {
                    set(change)
                    void keep(change)
                  }}
                />
                <TextField
                  {...typedIn('address1')}
                  label={m.address_labels_address1()}
                  autoComplete="address-line1"
                />
              </>
            ) : (
              <AddressFields
                fields={fields}
                typedIn={typedIn}
                onState={(state) => {
                  set({ state })
                  // The price of delivery can depend on it.
                  if (findState(states, state)) void keep({ state })
                }}
              />
            )}
            <Field data-name="note">
              <FieldLabel>
                {m.checkout_note()} <Optional />
              </FieldLabel>
              <Textarea
                rows={2}
                maxLength={longest('note')}
                value={details.note}
                onChange={(event) => set({ note: event.target.value })}
                onBlur={() => void keep({})}
              />
            </Field>
          </Step>
          {cart.needsShipping && (
            <Step title={m.checkout_delivery()} id="cach-giao">
              {cart.shipping.length > 0 ? (
                <RadioGroup
                  aria-labelledby="cach-giao"
                  value={String(shippingId)}
                  onValueChange={(id) => {
                    setWay(Number(id))
                    void keep({ shippingId: Number(id) })
                  }}
                  className="gap-2.5"
                >
                  {cart.shipping.map((way) => {
                    const when = arrival(way)
                    return (
                      <ChoiceCard
                        key={way.id}
                        value={String(way.id)}
                        title={way.name}
                        detail={when && m.arrives({ when })}
                        price={formatFee(way.price)}
                      />
                    )
                  })}
                </RadioGroup>
              ) : (
                <p className="rounded-md bg-tile p-4">
                  {m.checkout_no_delivery()}{' '}
                  {site.zalo && (
                    <ParaglideMessage
                      message={m.checkout_ask_shop}
                      markup={{
                        link: ({ children }) => (
                          <a href={site.zalo} className="text-primary underline">
                            {children}
                          </a>
                        ),
                      }}
                    />
                  )}
                </p>
              )}
            </Step>
          )}
          <Step title={m.checkout_payment()} id="cach-tra">
            {payment ? (
              <RadioGroup
                aria-labelledby="cach-tra"
                value={payment}
                onValueChange={(value) => choose(value as PaymentMethod)}
                className="gap-2.5"
              >
                {methods.map((method) => {
                  const { title, hint } =
                    waysToPay[method === 'bank_transfer' && hasVietQR(shop) ? 'code' : method]
                  return <ChoiceCard key={method} value={method} title={title()} detail={hint()} />
                })}
              </RadioGroup>
            ) : (
              <p className="rounded-md bg-tile p-4">{m.checkout_no_payment()}</p>
            )}
          </Step>
          <div className="flex flex-col gap-4 md:hidden">
            <CodeForm cart={cart} />
            <div className={worksOut} data-busy={changing}>
              <Totals cart={cart} label={m.total()} />
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <div ref={alert} role="alert" className="font-medium text-sale empty:hidden">
              {problem ?? (cart.inStock ? undefined : m.checkout_not_in_stock())}
            </div>
            {!cart.inStock && (
              <Button look="outline" onClick={() => setOpen(true)}>
                {m.checkout_open_cart()}
              </Button>
            )}
            <Button ref={send} onClick={submit} disabled={!ready} className="w-full">
              {ready && !busy
                ? m.checkout_order_total({ total: formatMoney(cart.total) })
                : m.checkout_order()}
            </Button>
            {/* Lets Enter send the form: it presses the button above, which keeps itself busy. */}
            <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
            <p className="text-sm text-muted-foreground">
              <ParaglideMessage
                message={m.checkout_consent}
                markup={{
                  terms: ({ children }) => (
                    <PolicyLink page="dieu-kien" target="_blank">
                      {children}
                    </PolicyLink>
                  ),
                  privacy: ({ children }) => (
                    <PolicyLink page="bao-mat" target="_blank">
                      {children}
                    </PolicyLink>
                  ),
                }}
              />
            </p>
          </div>
        </form>
        <aside
          aria-label={m.checkout_summary()}
          className="sticky top-6 hidden flex-col gap-5 self-start rounded-md bg-tile p-6 md:flex"
        >
          {items}
          <CodeForm cart={cart} />
          <div className={worksOut} data-busy={changing}>
            <Totals cart={cart} label={m.total()} />
          </div>
        </aside>
      </main>
    </>
  )
}

function Step({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3.5">
      <h2 id={id} className="text-lg font-medium">
        {title}
      </h2>
      <div className="fields flex flex-col">{children}</div>
    </section>
  )
}

function ChoiceCard({
  value,
  title,
  detail,
  price,
}: {
  value: string
  title: string
  detail?: string
  price?: string
}) {
  return (
    <label className="flex pressable cursor-pointer items-start gap-3 rounded-md border border-input p-3.5 [--pressed:0.99] has-data-checked:border-primary has-data-checked:bg-primary-subtle has-data-checked:ring-1 has-data-checked:ring-primary">
      <Radio value={value} className="mt-0.5 size-5">
        <RadioIndicator />
      </Radio>
      <span className="flex-1">
        <span className="block font-medium">{title}</span>
        {detail && <span className="block text-sm text-muted-foreground">{detail}</span>}
      </span>
      {price && <span className="font-medium">{price}</span>}
    </label>
  )
}

function Items({ cart, asked }: { cart: Cart; asked: Asked }) {
  const { formatMoney } = useMoney()
  return (
    <ul className="flex flex-col gap-3.5">
      {cart.lines.map((line) => (
        <li
          key={line.id}
          className={`${asked.get(line.id) === 0 ? 'hidden' : 'grid'} grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3`}
        >
          <div className="aspect-4/5 overflow-hidden rounded-sm bg-background">
            <Photo id={line.imageId} alt="" size="thumb" />
          </div>
          <div className="min-w-0 text-sm">
            <p className="line-clamp-3 font-medium">{line.title}</p>
            <p className="text-muted-foreground">
              {[line.variantTitle, m.quantity({ count: asked.get(line.id) ?? line.quantity })]
                .filter(Boolean)
                .join('. ')}
            </p>
          </div>
          <p
            className={`text-sm font-medium whitespace-nowrap ${worksOut}`}
            data-busy={asked.size > 0 || undefined}
          >
            {formatMoney(line.unitPrice * line.quantity - line.discount)}
          </p>
        </li>
      ))}
    </ul>
  )
}
