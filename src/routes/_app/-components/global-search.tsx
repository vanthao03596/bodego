import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from '@ui-sdk/react/command'
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogShortcut,
  DialogTitle,
  DialogTrigger,
} from '@ui-sdk/react/dialog'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { SearchIcon } from '../../../components/icons'
import { pagesFor } from '../../../config/navigation'
import { useSessionUser } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import { formatMoney } from '../../../lib/money'
import { formatPhone } from '../../../lib/phone'
import { useDebounced } from '../../../lib/use-debounced'
import { cn, errorMessage } from '../../../lib/utils'
import { customersResource } from '../../../features/customers/api'
import { ordersResource } from '../../../features/orders/api'
import { productsResource } from '../../../features/products/api'
import { Thumbnail } from '../../../features/products/thumbnail'
import { t } from '../../../lib/text'

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replaceAll(/\p{Diacritic}/gu, '')
    .replaceAll(/[đĐ]/g, 'd')
    .toLowerCase()

interface GlobalSearchProps {
  className?: string
  /** Shows the button as an icon only. */
  collapsed?: boolean
}

/**
 * Finds an order, product, customer or page from anywhere. The app shell shows it once,
 * because it also listens for the shortcut.
 */
export function GlobalSearch({ className, collapsed = false }: GlobalSearchProps) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        shortcut="mod+k"
        aria-label={t('Tìm đơn hàng, sản phẩm, khách hàng')}
        className={cn('min-w-0 gap-2 text-muted-foreground', className)}
      >
        <SearchIcon className="size-4 shrink-0" />
        {!collapsed && (
          <>
            <span className="truncate">{t('Tìm kiếm')}</span>
            <DialogShortcut className="ml-auto max-md:hidden" />
          </>
        )}
      </DialogTrigger>
      <DialogBackdrop data-instant />
      {/* At the top, where it stays while the number of results changes. */}
      <DialogContent
        data-instant // Opened with a key, many times a day.
        initialFocus="input"
        className="top-[10vh] bottom-auto my-0 max-w-xl gap-3 p-3 sm:w-full"
      >
        <DialogTitle className="sr-only">{t('Tìm kiếm')}</DialogTitle>
        {open && <Search onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

interface Found {
  value: string
  open: () => Promise<void>
  content: ReactNode
  detail?: string | null
}

function Search({ onDone }: { onDone: () => void }) {
  const navigate = useNavigate()
  const user = useSessionUser()
  const [text, setText] = useState('')
  const q = text.trim()
  const settled = useDebounced(q, 250)
  const enabled = settled !== ''
  const params = { q: settled, pageSize: 5 }
  const orders = useQuery({
    ...ordersResource.queries.list({ ...params, sort: 'createdAt', dir: 'desc' }),
    enabled: enabled && allows(user, 'orders.view'),
  })
  const customers = useQuery({
    ...customersResource.queries.list({ ...params, sort: 'name' }),
    enabled: enabled && allows(user, 'customers.view'),
  })
  const products = useQuery({
    ...productsResource.queries.list({ ...params, sort: 'title' }),
    enabled: enabled && allows(user, 'products.view'),
  })
  const queries = [orders, customers, products]
  const error = queries.find((query) => query.error)?.error
  const loading = q !== '' && (q !== settled || queries.some((query) => query.isLoading))

  const pages = (user ? pagesFor(user) : []).filter(({ label }) => plain(label).includes(plain(q)))

  // Not before all of them are there: a quick Enter would open something else.
  const fresh = q !== '' && !loading
  const groups: Array<{ label: string; found: Array<Found> }> = [
    {
      label: t('Đơn hàng'),
      found: (fresh ? (orders.data?.items ?? []) : []).map(({ id, number, customer, total }) => ({
        value: `order-${id}`,
        open: () => navigate({ to: '/orders/$orderId', params: { orderId: id } }),
        content: `${number}, ${customer}`,
        detail: formatMoney(total),
      })),
    },
    {
      label: t('Khách hàng'),
      found: (fresh ? (customers.data?.items ?? []) : []).map(({ id, name, phone, email }) => ({
        value: `customer-${id}`,
        open: () => navigate({ to: '/customers/$customerId', params: { customerId: id } }),
        content: name,
        detail: phone === null ? email : formatPhone(phone),
      })),
    },
    {
      label: t('Sản phẩm'),
      found: (fresh ? (products.data?.items ?? []) : []).map(
        ({ id, title, imageId, minPrice }) => ({
          value: `product-${id}`,
          open: () => navigate({ to: '/products/$productId', params: { productId: id } }),
          content: (
            <span className="flex items-center gap-3">
              <Thumbnail imageId={imageId} />
              {title}
            </span>
          ),
          detail: minPrice === null ? null : formatMoney(minPrice),
        }),
      ),
    },
    {
      label: t('Trang'),
      found: (loading ? [] : pages).map(({ to, label, icon: Icon }) => ({
        value: `page-${to}`,
        open: () => navigate({ to }),
        content: (
          <span className="flex items-center gap-2.5">
            <Icon />
            {label}
          </span>
        ),
      })),
    },
  ].filter(({ found }) => found.length > 0)

  return (
    <Command
      className="w-full max-w-none"
      filter={false}
      query={text}
      onQueryChange={setText}
      status={loading ? 'loading' : error ? 'error' : 'idle'}
      onAction={(value) => {
        onDone()
        void groups
          .flatMap(({ found }) => found)
          .find((one) => one.value === value)
          ?.open()
      }}
    >
      <div data-slot="row">
        <SearchIcon className="size-4 shrink-0" />
        <CommandInput
          aria-label={t('Tìm đơn hàng, sản phẩm, khách hàng')}
          placeholder={t('Mã đơn, mã vận đơn, số điện thoại, tên, sản phẩm')}
        />
      </div>
      {loading && <p className="px-3 py-2 text-sm text-muted-foreground">{t('Đang tìm…')}</p>}
      {error && !loading && (
        <p role="alert" className="px-3 py-2 text-sm text-danger">
          {errorMessage(error)}
        </p>
      )}
      <CommandEmpty>{loading || error ? null : t('Không tìm thấy “{q}”.', { q })}</CommandEmpty>
      <CommandList className="max-h-[60vh]">
        {groups.map(({ label, found }) => (
          <CommandGroup key={label}>
            <CommandGroupLabel>{label}</CommandGroupLabel>
            {found.map(({ value, content, detail }) => (
              <CommandItem key={value} value={value} className="justify-between gap-3">
                <span className="min-w-0 truncate">{content}</span>
                {detail && (
                  <span className="shrink-0 text-muted-foreground tabular-nums">{detail}</span>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  )
}
