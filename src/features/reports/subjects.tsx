import type { LinkProps } from '@tanstack/react-router'

import { RowLink } from '../../components/links'
import type { ListColumn } from '../../components/list'
import { placeName, shopPlaceLabel } from '../customers/address'
import { daysText } from '../dashboard/model'
import { TOTAL, monthText } from './columns'
import type { SalesGroup, Subject } from './model'
import { t } from '../../lib/text'

export const subjectHeaders: Record<SalesGroup, string> = {
  day: t('Ngày // a unit'),
  week: t('Tuần'),
  month: t('Tháng'),
  product: t('Sản phẩm // one'),
  variant: t('Phân loại'),
  category: t('Danh mục // one'),
  channel: t('Kênh bán'),
  city: t('Khu vực // in reports'),
  customer: t('Khách hàng // one'),
  staff: t('Nhân viên // one'),
}

/** What the orders, products or customers of the row without a name have in common. */
const nameless: Partial<Record<SalesGroup, string>> = {
  category: t('Chưa có danh mục'),
  channel: t('Không có kênh'),
  city: t('Không có địa chỉ giao'),
  customer: t('Khách đã xóa'),
  staff: t('Khách tự đặt'),
}

export const stepName = (by: SalesGroup, from: string, to: string) =>
  by === 'month' ? monthText(from, to) : daysText(from, to)

export function subjectName(by: SalesGroup, { id, name, from, to }: Subject) {
  if (id === TOTAL) return t('Tổng cộng')
  if (from && to) return stepName(by, from, to)
  if (by === 'city' && name) return placeName(name)
  return name ?? nameless[by] ?? ''
}

/** A shop in a country that is one city, like Singapore, has no places to compare. */
export const isUseful = (by: SalesGroup) => by !== 'city' || shopPlaceLabel() !== undefined

/** The row that adds up the others is about nothing in particular. */
export const everything: Subject = {
  id: TOTAL,
  name: null,
  variant: null,
  sku: null,
  from: null,
  to: null,
  productId: null,
  variantId: null,
  categoryId: null,
  channelId: null,
  customerId: null,
  staffId: null,
}

interface Shown {
  by: SalesGroup
  from: string
  to: string
  channelId?: number
  categoryId?: number
  /** Leaves out the cancelled orders. */
  state?: 'valid'
}

/** The orders that a row counts. None for what has no name to look for, like a deleted product. */
export function ordersBehind(row: Subject, { by, from, to, channelId, categoryId, state }: Shown) {
  const { productId, variantId, customerId, staffId } = row
  const known = {
    day: row.from,
    week: row.from,
    month: row.from,
    product: productId,
    variant: variantId,
    category: row.categoryId,
    channel: row.channelId,
    city: row.name,
    customer: customerId,
    staff: staffId,
  }[by]
  if (row.id !== TOTAL && !known) return undefined
  return {
    to: '/orders',
    search: {
      state,
      from: row.from ?? from,
      to: row.to ?? to,
      channelId: row.channelId ?? channelId,
      categoryId: row.categoryId ?? categoryId,
      productId: productId ?? undefined,
      variantId: variantId ?? undefined,
      customerId: customerId ?? undefined,
      staffId: staffId ?? undefined,
      city: by === 'city' ? (row.name ?? undefined) : undefined,
    },
  } as const
}

/** The first column: what a row is about. `ordersOf` opens its orders, for people who may see them. */
export const subjectColumn = <TRow extends Subject>(
  by: SalesGroup,
  ordersOf: (row: TRow) => Pick<LinkProps, 'to' | 'search'> | undefined,
): ListColumn<TRow, 'name'> => ({
  id: 'name',
  header: subjectHeaders[by],
  sortKey: 'name',
  className: 'min-w-40',
  value:
    by === 'variant'
      ? {
          [t('Sản phẩm // one')]: (row) => subjectName(by, row),
          [t('Phân loại')]: ({ variant }) => variant,
          SKU: ({ sku }) => sku,
        }
      : (row) => subjectName(by, row),
  cell: (row) => {
    const link = ordersOf(row)
    const name = subjectName(by, row)
    const details = [row.variant, row.sku].filter(Boolean).join(' · ')
    return (
      <>
        {link ? <RowLink {...link}>{name}</RowLink> : name}
        {details && <span className="block text-muted-foreground">{details}</span>}
      </>
    )
  },
})
