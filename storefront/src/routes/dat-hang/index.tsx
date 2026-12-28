import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { Textarea } from '@ui-sdk/react/textarea'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { Button, ButtonLink, Link, iconLook } from '../../components/button'
import { Totals, worksOut } from '../../components/cart-drawer'
import { useCart } from '../../components/cart-provider'
import { BackIcon } from '../../components/icons'
import { Photo } from '../../components/photo'
import { Message } from '../../components/problem-page'
import { addressFields, addressProblem, findState } from '../../lib/address'
import type { AddressField, Part } from '../../lib/address'
import { emailProblem, phoneProblem } from '../../lib/format'
import { pageHead } from '../../lib/head'
import { sameQuantities, withAsked } from '../../lib/line-changes'
import type { Asked } from '../../lib/line-changes'
import type { Cart, Details } from '../../lib/shop'
import { useDates, useMoney, useShop } from '../../lib/use-shop'
import { placeOrder, takeUnseenOrder } from '../../shop/cart.functions'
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
  head: ({ matches }) => pageHead(matches, { title: 'Đặt hàng', path: '/dat-hang', hidden: true }),
  component: CheckoutPage,
})

function CheckoutPage() {
  const { cart } = useCart()
  const { site } = useShop()
  // Stays while the page moves on to the order, when the cart is already gone.
  const [last, setLast] = useState(cart)
  if (cart && cart !== last) setLast(cart)
  const shown = cart ?? last
  return (
    <>
      <header className="border-b border-border pt-[env(safe-area-inset-top,0px)]">
        <div className="shell grid h-14 grid-cols-[2.75rem_1fr_2.75rem] items-center md:h-[4.5rem]">
          <Link to="/san-pham" aria-label="Quay lại mua hàng" className={`${iconLook} -ml-2.5`}>
            <BackIcon />
          </Link>
          <Link
            to="/"
            className="truncate text-center text-lg font-extrabold tracking-wide md:text-xl"
          >
            {site.name}
          </Link>
        </div>
      </header>
      {shown && shown.lines.length > 0 ? (
        <Checkout cart={shown} />
      ) : (
        <Message title="Giỏ hàng đang trống" text="Chọn sản phẩm rồi quay lại đây để đặt hàng.">
          <ButtonLink to="/san-pham">Xem sản phẩm</ButtonLink>
        </Message>
      )}
    </>
  )
}

type Name = 'name' | 'phone' | 'email' | Part

interface Refused {
  message: string
  about: string
}

/** What people type, and don't choose from a list. */
const typedNames = ['name', 'phone', 'email', 'address1', 'address2', 'postcode', 'note'] as const

/** In Vietnam the province and the ward come first: they are chosen, and the street is in them. */
const vietnam: ReadonlyArray<Part> = ['city', 'ward', 'address1']

function check(details: Details, country: string, fields: ReadonlyArray<AddressField>) {
  const found: Partial<Record<Name, string>> = {
    name: details.name.trim() ? undefined : 'Nhập họ tên người nhận.',
    phone: phoneProblem(details.phone, country),
    email: emailProblem(details.email),
  }
  for (const field of fields) found[field.name] = addressProblem(field, details)
  if (country === 'VN') {
    found.city = details.city ? undefined : 'Chọn tỉnh, thành phố.'
    found.ward = details.ward ? undefined : 'Chọn phường, xã.'
  }
  return found
}

function Checkout({ cart }: { cart: Cart }) {
  const { site, shop } = useShop()
  const { arrival } = useDates()
  const { formatMoney, formatFee } = useMoney()
  const { asked, save, settle, refresh, clear, busy, notice } = useCart()
  const navigate = useNavigate()
  const form = useRef<HTMLFormElement>(null)
  const alert = useRef<HTMLDivElement>(null)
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
  const [payment, setPayment] = useState<'cod' | 'bank_transfer'>('cod')
  /** Fields that the customer has left, so that nobody is corrected while typing. */
  const [left, setLeft] = useState<ReadonlySet<Name>>(new Set())
  /** What the shop says about a value, for as long as the field has it. */
  const [refused, setRefused] = useState<Partial<Record<string, Refused>>>({})
  const [problem, setProblem] = useState<string>()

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
    if (problem) alert.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [problem])

  const focus = (name: Name) =>
    form.current?.querySelector<HTMLElement>(`[data-name="${name}"] input`)?.focus()

  const submit = async () => {
    setLeft(new Set(order))
    setProblem(undefined)
    const wrong = order.find((name) => found[name])
    if (wrong) return focus(wrong)
    try {
      const now = await settle()
      // Something was still being worked out. Nobody orders for a total they haven't seen.
      if (now && now.total !== cart.total) {
        setProblem(`Tổng tiền vừa đổi thành ${formatMoney(now.total)}. Xem lại rồi bấm Đặt hàng.`)
        return
      }
      // The shop refused a quantity, which can leave the total as it was.
      if (now && !sameQuantities(lines, now.lines)) {
        setProblem('Số lượng trong giỏ vừa đổi. Xem lại rồi bấm Đặt hàng.')
        return
      }
      const result = await placeOrder({
        data: { details: toSend({}), paymentMethod: payment, total: cart.total },
      })
      if (result.ok) {
        await navigate({ to: '/don-hang/$id', params: { id: result.value }, replace: true })
        clear()
        return
      }
      const field = order.find((name) => name === result.field)
      if (field) {
        refuse([{ field, message: result.message }], details)
        focus(field)
        return
      }
      setProblem(result.message)
      // The price or the stock changed: show what it is now.
      if (result.status < 500) await refresh()
    } catch {
      setProblem('Chưa kết nối được. Kiểm tra mạng rồi bấm lại, đơn sẽ không bị đặt hai lần.')
    }
  }

  const ready = cart.inStock && (cart.shippingId !== 0 || !cart.needsShipping)
  const changing = asked.size > 0 || undefined
  const items = <Items cart={cart} asked={asked} />
  return (
    <>
      <Collapsible className="border-b border-border bg-tile md:hidden">
        <CollapsibleTrigger className="flex min-h-14 w-full items-center gap-2 border-0 bg-transparent px-4 text-base font-semibold">
          Xem đơn hàng ({lines.reduce((sum, line) => sum + line.quantity, 0)} món)
          <span
            className={`order-last ml-auto shrink-0 text-lg whitespace-nowrap ${worksOut}`}
            data-busy={changing}
          >
            {formatMoney(cart.total)}
          </span>
        </CollapsibleTrigger>
        <CollapsiblePanel className="px-4 pb-5">{items}</CollapsiblePanel>
      </Collapsible>
      <main className="shell grid pt-6 pb-10 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:gap-14 md:pt-10">
        <form
          ref={form}
          noValidate
          className="flex min-w-0 flex-col gap-8"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <h1 className="text-3xl font-extrabold">Đặt hàng</h1>
          {notice && (
            <p role="status" className="rounded-md bg-tile p-4">
              {notice}
            </p>
          )}
          <Step title="Người nhận">
            <TextField {...typedIn('name')} label="Họ tên" autoComplete="name" maxLength={150} />
            <TextField
              {...typedIn('phone')}
              label="Số điện thoại"
              type="tel"
              autoComplete="tel"
              maxLength={30}
            />
            {shop.emails && (
              <TextField
                {...typedIn('email')}
                label="Email"
                optional
                hint="Shop báo vào đây khi nhận đơn và khi gửi hàng."
                type="email"
                autoComplete="email"
                maxLength={200}
              />
            )}
          </Step>
          <Step title="Địa chỉ nhận hàng">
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
                  label="Số nhà, tên đường"
                  autoComplete="address-line1"
                  maxLength={300}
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
                Ghi chú cho người giao <Optional />
              </FieldLabel>
              <Textarea
                rows={2}
                maxLength={1000}
                value={details.note}
                onChange={(event) => set({ note: event.target.value })}
                onBlur={() => void keep({})}
              />
            </Field>
          </Step>
          {cart.needsShipping && (
            <Step title="Cách giao" id="cach-giao">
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
                  {cart.shipping.map((way) => (
                    <ChoiceCard
                      key={way.id}
                      value={String(way.id)}
                      title={way.name}
                      detail={arrival(way) && `Nhận khoảng ${arrival(way)}`}
                      price={formatFee(way.price)}
                    />
                  ))}
                </RadioGroup>
              ) : (
                <p className="rounded-md bg-tile p-4">
                  Shop chưa giao được tới địa chỉ này.
                  {site.zalo && (
                    <>
                      {' '}
                      <a href={site.zalo} className="text-primary underline">
                        Nhắn Zalo cho shop
                      </a>{' '}
                      để được giúp.
                    </>
                  )}
                </p>
              )}
            </Step>
          )}
          <Step title="Cách trả tiền" id="cach-tra">
            <RadioGroup
              aria-labelledby="cach-tra"
              value={payment}
              onValueChange={(value) => setPayment(value as typeof payment)}
              className="gap-2.5"
            >
              <ChoiceCard
                value="cod"
                title="Trả tiền khi nhận hàng"
                detail="Đưa tiền mặt cho người giao"
              />
              {site.transfer && (
                <ChoiceCard
                  value="bank_transfer"
                  title="Chuyển khoản bằng mã QR"
                  detail="Mã hiện ra sau khi đặt hàng"
                />
              )}
            </RadioGroup>
          </Step>
          <div className="flex flex-col gap-4 md:hidden">
            <CodeForm cart={cart} />
            <div className={worksOut} data-busy={changing}>
              <Totals cart={cart} label="Tổng cộng" />
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <div ref={alert} role="alert" className="font-semibold text-sale empty:hidden">
              {problem ??
                (cart.inStock
                  ? undefined
                  : 'Có món trong giỏ không đủ hàng. Hãy mở giỏ hàng để bớt số lượng hoặc bỏ món đó.')}
            </div>
            {!cart.inStock && <OpenCart />}
            <Button onClick={submit} disabled={!ready} className="w-full">
              Đặt hàng{ready && !busy && `, ${formatMoney(cart.total)}`}
            </Button>
            <p className="text-sm text-muted-foreground">
              Bấm Đặt hàng là bạn đồng ý với{' '}
              <Link
                to="/chinh-sach/$page"
                params={{ page: 'dieu-kien' }}
                target="_blank"
                className="text-primary underline"
              >
                điều kiện mua hàng
              </Link>{' '}
              và{' '}
              <Link
                to="/chinh-sach/$page"
                params={{ page: 'bao-mat' }}
                target="_blank"
                className="text-primary underline"
              >
                chính sách bảo mật
              </Link>
              .
            </p>
          </div>
        </form>
        <aside
          aria-label="Đơn hàng"
          className="sticky top-6 hidden flex-col gap-5 self-start rounded-md bg-tile p-6 md:flex"
        >
          {items}
          <CodeForm cart={cart} />
          <div className={worksOut} data-busy={changing}>
            <Totals cart={cart} label="Tổng cộng" />
          </div>
        </aside>
      </main>
    </>
  )
}

function OpenCart() {
  const { setOpen } = useCart()
  return (
    <Button look="outline" onClick={() => setOpen(true)}>
      Mở giỏ hàng
    </Button>
  )
}

function Step({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3.5">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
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
    <label className="flex cursor-pointer items-start gap-3 rounded-md border border-gray-400 p-3.5 transition-colors has-data-checked:border-primary has-data-checked:bg-primary-subtle has-data-checked:ring-1 has-data-checked:ring-primary">
      <Radio value={value} className="mt-0.5 size-5">
        <RadioIndicator />
      </Radio>
      <span className="flex-1">
        <span className="block font-semibold">{title}</span>
        {detail && <span className="block text-sm text-muted-foreground">{detail}</span>}
      </span>
      {price && <span className="font-semibold">{price}</span>}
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
          <div className="aspect-[5/6] overflow-hidden rounded-sm bg-white">
            <Photo id={line.imageId} alt="" />
          </div>
          <div className="min-w-0 text-sm">
            <p className="font-semibold break-words">{line.title}</p>
            <p className="text-muted-foreground">
              {[line.variantTitle, `Số lượng ${asked.get(line.id) ?? line.quantity}`]
                .filter(Boolean)
                .join('. ')}
            </p>
          </div>
          <p
            className={`text-sm font-semibold whitespace-nowrap ${worksOut}`}
            data-busy={asked.size > 0 || undefined}
          >
            {formatMoney(line.unitPrice * line.quantity - line.discount)}
          </p>
        </li>
      ))}
    </ul>
  )
}
