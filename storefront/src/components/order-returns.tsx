import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@ui-sdk/react/select'
import { Textarea } from '@ui-sdk/react/textarea'
import { useId, useRef, useState } from 'react'

import { choiceOf, keyOf, problemsOf, toItems, wishes } from '../lib/return-request'
import type { Choice, ChoiceProblems, Choices } from '../lib/return-request'
import { returnReasons } from '../lib/shop'
import type {
  Order,
  OrderReturn,
  Refusal,
  ReturnReason,
  ReturnRequest,
  Returnable,
} from '../lib/shop'
import { useDates, useMoney } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { Button } from './button'
import { Photo } from './photo'

interface OrderReturnsProps {
  order: Order
  /** Sends it and shows the order as it is then. Says what's wrong if the shop refuses. */
  ask: (request: ReturnRequest) => Promise<Refusal | undefined>
}

/** What the customer sent back of the order or asked to, and a form to ask for more. */
export function OrderReturns({ order, ask }: OrderReturnsProps) {
  const { formatDay } = useDates()
  const [open, setOpen] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const { returns, returnable, returnUntil } = order
  if (returns.length === 0 && returnable.length === 0) return null
  const close = () => {
    setOpen(false)
    heading.current?.focus()
  }
  return (
    <section className="flex flex-col gap-4">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-medium outline-none">
        {m.returns_title()}
      </h2>
      {returns.length > 0 && (
        <ul className="flex flex-col gap-3">
          {returns.map((one) => (
            <Asked key={one.name} record={one} />
          ))}
        </ul>
      )}
      {returnable.length > 0 && !open && (
        <div className="flex flex-col items-start gap-2">
          <Button look="outline" onClick={() => setOpen(true)}>
            {returns.length > 0 ? m.returns_ask_more() : m.returns_ask()}
          </Button>
          {returnUntil && (
            <p className="text-sm text-muted-foreground">
              {/* It ends as the next day starts. */}
              {m.returns_until({ day: formatDay(new Date(Date.parse(returnUntil) - 1)) })}
            </p>
          )}
        </div>
      )}
      {returnable.length > 0 && open && (
        <RequestForm returnable={returnable} ask={ask} onClose={close} />
      )}
    </section>
  )
}

const reasons: Record<ReturnReason, () => string> = {
  too_small: m.returns_reasons_too_small,
  too_large: m.returns_reasons_too_large,
  changed_mind: m.returns_reasons_changed_mind,
  not_as_described: m.returns_reasons_not_as_described,
  wrong_item: m.returns_reasons_wrong_item,
  defective: m.returns_reasons_defective,
  other: m.returns_reasons_other,
}

const list = (items: OrderReturn['items']) =>
  items
    .map(({ title, variantTitle, quantity }) =>
      [`${quantity} ${title}`, variantTitle].filter(Boolean).join(', '),
    )
    .join('; ')

function stateOf({ name, status, declineReason, exchange, exchangeSent }: OrderReturn) {
  const added = exchange.length > 0 && exchangeSent && m.returns_exchange_sent()
  switch (status) {
    case 'requested':
      return m.returns_requested()
    case 'open':
      return [m.returns_approved({ name }), added].filter(Boolean).join(' ')
    case 'closed':
      return [m.returns_closed(), added].filter(Boolean).join(' ')
    case 'declined':
      return declineReason
        ? m.returns_declined_reason({ reason: declineReason })
        : m.returns_declined()
  }
}

function Asked({ record }: { record: OrderReturn }) {
  const { formatMoment } = useDates()
  const { formatMoney } = useMoney()
  const { name, at, items, exchange, shippingFee, status } = record
  return (
    <li className="rounded-md border border-border p-4 text-sm">
      <p className="text-base font-medium">
        {exchange.length > 0 ? m.returns_exchange_name({ name }) : m.returns_return_name({ name })}
      </p>
      <p className="text-muted-foreground">{formatMoment(at)}</p>
      <p className="mt-2">{stateOf(record)}</p>
      <dl className="mt-2 flex flex-col gap-1 text-muted-foreground">
        <Detail name={m.returns_send_back()} value={list(items)} />
        {exchange.length > 0 && <Detail name={m.returns_get_instead()} value={list(exchange)} />}
        {shippingFee > 0 && status !== 'declined' && (
          <Detail name={m.returns_postage()} value={formatMoney(shippingFee)} />
        )}
      </dl>
    </li>
  )
}

const Detail = ({ name, value }: { name: string; value: string }) => (
  <div>
    <dt className="inline">{name}: </dt>
    <dd className="inline text-foreground">{value}</dd>
  </div>
)

function RequestForm({
  returnable,
  ask,
  onClose,
}: { returnable: Order['returnable']; onClose: () => void } & Pick<OrderReturnsProps, 'ask'>) {
  // Sent twice, it's still one request.
  const [key] = useState(() => crypto.randomUUID())
  const [choices, setChoices] = useState<Choices>({})
  const [tried, setTried] = useState(false)
  const [problem, setProblem] = useState<string>()
  const only = returnable.length === 1

  const send = async () => {
    setTried(true)
    setProblem(undefined)
    const items = toItems(returnable, choices)
    if (!items) {
      const none = returnable.every((item) => !choiceOf(choices, item, only).chosen)
      setProblem(none ? m.returns_nothing_chosen() : m.returns_unfinished())
      return
    }
    try {
      const refusal = await ask({ key, items })
      if (refusal) setProblem(refusal.message)
      else onClose()
    } catch {
      setProblem(m.returns_offline())
    }
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-5 rounded-md border border-border p-4 md:p-6"
      onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}
    >
      {returnable.map((item) => {
        const choice = choiceOf(choices, item, only)
        return (
          <Item
            key={keyOf(item)}
            item={item}
            choice={choice}
            only={only}
            problems={tried && choice.chosen ? problemsOf(choice, item) : {}}
            onChange={(change) => {
              setProblem(undefined)
              setChoices((now) => ({
                ...now,
                [keyOf(item)]: { ...choiceOf(now, item, only), ...change },
              }))
            }}
          />
        )
      })}
      <p role="alert" className="font-medium text-sale empty:hidden">
        {problem}
      </p>
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <Button type="button" onClick={send}>
          {m.returns_send()}
        </Button>
        <Button type="button" look="outline" onClick={onClose}>
          {m.returns_cancel()}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{m.returns_hint()}</p>
      {/* Lets Enter send the form: the button above keeps itself busy. */}
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  )
}

interface ItemProps {
  item: Returnable
  choice: Choice
  /** There's nothing else to choose. */
  only: boolean
  problems: ChoiceProblems
  onChange: (change: Partial<Choice>) => void
}

function Item({ item, choice, only, problems, onChange }: ItemProps) {
  const { formatMoney } = useMoney()
  const id = useId()
  const { title, variantTitle, imageId, quantity } = item
  const about = (
    <>
      <span className="block aspect-4/5 w-14 shrink-0 overflow-hidden rounded-sm bg-tile">
        <Photo id={imageId} alt="" size="thumb" />
      </span>
      <span className="min-w-0 text-sm">
        <span className="block font-medium break-words">{title}</span>
        <span className="block text-muted-foreground">{variantTitle}</span>
      </span>
    </>
  )
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-3.5">
      {only ? (
        <div id={id} className="flex items-center gap-3">
          {about}
        </div>
      ) : (
        <label id={id} className="flex cursor-pointer items-center gap-3">
          <Checkbox
            checked={choice.chosen}
            onCheckedChange={(chosen) => onChange({ chosen: chosen === true })}
          >
            <CheckboxIndicator />
          </Checkbox>
          {about}
        </label>
      )}
      {choice.chosen && (
        <div className="grid gap-3.5 sm:grid-cols-2">
          {quantity > 1 && (
            <Choose
              label={m.returns_quantity()}
              options={Array.from({ length: quantity }, (_, index) => ({
                value: String(index + 1),
                label: String(index + 1),
              }))}
              value={String(choice.quantity)}
              onChange={(value) => onChange({ quantity: Number(value) })}
            />
          )}
          <Choose
            label={m.returns_reason()}
            options={returnReasons.map((value) => ({ value, label: reasons[value]() }))}
            placeholder={m.returns_choose_reason()}
            value={choice.reason}
            error={problems.reason}
            onChange={(value) => onChange({ reason: value as ReturnReason })}
          />
          <Choose
            label={m.returns_wish()}
            options={wishes(item, formatMoney)}
            value={String(choice.variantId)}
            error={problems.variantId}
            onChange={(value) => onChange({ variantId: Number(value) })}
          />
          <Field className="sm:col-span-2">
            <FieldLabel>
              {m.returns_note()}{' '}
              <span className="font-normal text-muted-foreground">{m.optional()}</span>
            </FieldLabel>
            <Textarea
              rows={2}
              maxLength={500}
              value={choice.note}
              onChange={(event) => onChange({ note: event.target.value })}
            />
          </Field>
        </div>
      )}
    </div>
  )
}

function Choose({
  label,
  options,
  placeholder,
  value,
  error,
  onChange,
}: {
  label: string
  options: Array<{ value: string; label: string; disabled?: boolean }>
  placeholder?: string
  value: string | null
  error?: string
  onChange: (value: string) => void
}) {
  return (
    <Field invalid={error !== undefined}>
      <FieldLabel>{label}</FieldLabel>
      <Select
        items={options}
        value={value}
        onValueChange={(next) => {
          if (typeof next === 'string') onChange(next)
        }}
      >
        <SelectTrigger>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent />
      </Select>
      <FieldError match>{error}</FieldError>
    </Field>
  )
}
