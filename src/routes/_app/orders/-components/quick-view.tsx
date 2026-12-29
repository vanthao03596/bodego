import { useQuery } from '@tanstack/react-query'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import { useState } from 'react'

import { buttonLook } from '../../../../components/styles'
import { Skeleton } from '../../../../components/ui'
import { formatCount } from '../../../../lib/format'
import { errorMessage } from '../../../../lib/utils'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { ordersResource } from '../../../../features/orders/api'
import { lineName } from '../../../../features/orders/draft'
import type { OrderRow } from '../../../../features/orders/model'
import { t } from '../../../../lib/text'

/** The number of items of an order. Pressing it shows which ones, without leaving the list. */
export function QuickView({ order }: { order: OrderRow }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        {...buttonLook({ variant: 'ghost', size: 'sm' })}
        aria-label={t('Xem {count} sản phẩm của {number}', {
          count: formatCount(order.itemCount),
          number: order.number,
        })}
        className="-my-1 flush-r tabular-nums underline decoration-dotted underline-offset-4 pointer-coarse:-my-2"
      >
        {formatCount(order.itemCount)}
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] text-left">
        <PopoverTitle>{t('Sản phẩm trong {number}', { number: order.number })}</PopoverTitle>
        {open && <Items id={order.id} />}
      </PopoverContent>
    </Popover>
  )
}

function Items({ id }: { id: number }) {
  const { data, error } = useQuery(ordersResource.queries.detail(id))
  if (error) {
    return (
      <p role="alert" className="text-sm text-danger">
        {errorMessage(error)}
      </p>
    )
  }
  if (!data) return <Skeleton className="h-10" />
  return (
    <ul className="grid max-h-80 gap-3 overflow-y-auto text-sm">
      {data.lines
        .filter(({ quantity, removed }) => quantity > removed)
        .map((line) => (
          <li key={line.id} className="flex items-center gap-3">
            <Thumbnail imageId={line.imageId} />
            <span className="min-w-0 flex-1">{lineName(data, line.id)}</span>
            <span className="tabular-nums">× {formatCount(line.quantity - line.removed)}</span>
          </li>
        ))}
    </ul>
  )
}
