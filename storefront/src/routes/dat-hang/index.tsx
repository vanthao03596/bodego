import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { Textarea } from '@ui-sdk/react/textarea'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'

import { Button, ButtonLink, Link, iconLook } from '../../components/button'
import { Totals, worksOut } from '../../components/cart-drawer'
import { useCart } from '../../components/cart-provider'
import { BackIcon } from '../../components/icons'
import { Photo } from '../../components/photo'
import { Message } from '../../components/problem-page'
import { emailProblem, phoneProblem } from '../../lib/format'
import { pageHead } from '../../lib/head'
import { sameQuantities, withAsked } from '../../lib/line-changes'
import type { Asked } from '../../lib/line-changes'
import type { Cart, Details } from '../../lib/shop'
import { useDates, useMoney, useShop } from '../../lib/use-shop'
import { placeOrder, takeUnseenOrder } from '../../shop/cart.functions'
import { CodeForm } from './-components/code-form'
import { PlaceFields } from './-components/place-fields'

export const Route = createFileRoute('/dat-hang/')({
  // Only for a page load: inside the app the cart is known.
  beforeLoad: async () => {
    const id = import.meta.env.SSR ? await takeUnseenOrder() : null
    if (id) throw redirect({ to: '/don-hang/$id', params: { id } })
  },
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

type Name = 'name' | 'phone' | 'email' | 'city' | 'ward' | 'address1'
type Problems = Partial<Record<Name, string>>
const order: Array<Name> = ['name', 'phone', 'email', 'city', 'ward', 'address1']

function check(details: Details): Problems {
  const found: Problems = {
    name: details.name.trim() ? undefined : 'Nhập họ tên người nhận.',
    phone: phoneProblem(details.phone),
    email: emailProblem(details.email),
    city: details.city ? undefined : 'Chọn tỉnh, thành phố.',
    ward: details.ward ? undefined : 'Chọn phường, xã.',
    address1: details.address1.trim() ? undefined : 'Nhập số nhà và tên đường.',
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
  const [details, setDetails] = useState(cart.details)
  /** What was tapped, which shows and is sent before the shop has answered. */
  const [way, setWay] = useState(cart.shippingId)
  const [payment, setPayment] = useState<'cod' | 'bank_transfer'>('cod')
  /** Fields that the customer has left, so that nobody is corrected while typing. */
  const [left, setLeft] = useState<ReadonlySet<Name>>(new Set())
  const [refused, setRefused] = useState<Problems>({})
  const [problem, setProblem] = useState<string>()

  const lines = withAsked(cart.lines, asked)
  const shippingId = cart.shipping.some((one) => one.id === way) ? way : cart.shippingId
  const all = { ...details, shippingId }
  const found = check(all)
  const errorOf = (name: Name) => (left.has(name) ? (found[name] ?? refused[name]) : undefined)
  const leave = (name: Name) => setLeft((names) => new Set(names).add(name))
  const set = (change: Partial<typeof details>) => {
    setDetails((now) => ({ ...now, ...change }))
    setRefused({})
  }
  const keep = (change: Partial<Details>) => void save({ ...all, ...change })

  // On a slow connection people type, and browsers fill in, before the page listens.
  useLayoutEffect(() => {
    const typed = (name: string) =>
      form.current?.querySelector<HTMLInputElement>(`[data-name="${name}"] :is(input, textarea)`)
        ?.value
    setDetails((now) => ({
      ...now,
      name: typed('name') || now.name,
      phone: typed('phone') || now.phone,
      email: typed('email') || now.email,
      address1: typed('address1') || now.address1,
      note: typed('note') || now.note,
    }))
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
        data: { details: all, paymentMethod: payment, total: cart.total },
      })
      if (result.ok) {
        await navigate({ to: '/don-hang/$id', params: { id: result.value }, replace: true })
        clear()
        return
      }
      const field = order.find((name) => name === result.field)
      if (field) {
        setRefused({ [field]: result.message })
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
            <TextField
              name="name"
              label="Họ tên"
              error={errorOf('name')}
              autoComplete="name"
              maxLength={150}
              value={details.name}
              onChange={(event) => set({ name: event.target.value })}
              onBlur={() => {
                if (details.name) leave('name')
                keep({})
              }}
            />
            <TextField
              name="phone"
              label="Số điện thoại"
              error={errorOf('phone')}
              type="tel"
              autoComplete="tel"
              maxLength={30}
              value={details.phone}
              onChange={(event) => set({ phone: event.target.value })}
              onBlur={() => {
                if (details.phone) leave('phone')
                keep({})
              }}
            />
            {shop.emails && (
              <TextField
                name="email"
                label="Email"
                optional
                hint="Shop báo vào đây khi nhận đơn và khi gửi hàng."
                error={errorOf('email')}
                type="email"
                autoComplete="email"
                maxLength={200}
                value={details.email}
                onChange={(event) => set({ email: event.target.value })}
                onBlur={() => {
                  if (details.email) leave('email')
                  keep({})
                }}
              />
            )}
          </Step>
          <Step title="Địa chỉ nhận hàng">
            <PlaceFields
              city={details.city}
              ward={details.ward}
              cityError={errorOf('city')}
              wardError={errorOf('ward')}
              onChange={(change) => {
                set(change)
                keep(change)
              }}
            />
            <TextField
              name="address1"
              label="Số nhà, tên đường"
              error={errorOf('address1')}
              autoComplete="address-line1"
              maxLength={300}
              value={details.address1}
              onChange={(event) => set({ address1: event.target.value })}
              onBlur={() => {
                if (details.address1) leave('address1')
                keep({})
              }}
            />
            <Field data-name="note">
              <FieldLabel>
                Ghi chú cho người giao <Optional />
              </FieldLabel>
              <Textarea
                rows={2}
                maxLength={1000}
                value={details.note}
                onChange={(event) => set({ note: event.target.value })}
                onBlur={() => keep({})}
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
                    keep({ shippingId: Number(id) })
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

interface TextFieldProps extends ComponentProps<typeof Input> {
  name: Name
  label: string
  optional?: boolean
  hint?: string
  error?: string
}

function TextField({ name, label, optional, hint, error, ...input }: TextFieldProps) {
  return (
    <Field invalid={error !== undefined} data-name={name}>
      <FieldLabel>
        {label} {optional && <Optional />}
      </FieldLabel>
      <Input {...input} />
      {hint && !error && <FieldDescription>{hint}</FieldDescription>}
      <FieldError match>{error}</FieldError>
    </Field>
  )
}

const Optional = () => <span className="font-normal text-muted-foreground">(không bắt buộc)</span>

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
