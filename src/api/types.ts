export const customerStatuses = ['active', 'inactive', 'blocked'] as const
export type CustomerStatus = (typeof customerStatuses)[number]

export const customerTiers = ['standard', 'plus', 'vip'] as const
export type CustomerTier = (typeof customerTiers)[number]

export const orderStatuses = [
  'pending',
  'paid',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
] as const
export type OrderStatus = (typeof orderStatuses)[number]

export const sortDirections = ['asc', 'desc'] as const
export type SortDirection = (typeof sortDirections)[number]

export const customerSortKeys = [
  'name',
  'createdAt',
  'lastOrderAt',
  'totalSpent',
] as const
export type CustomerSortKey = (typeof customerSortKeys)[number]

export const orderSortKeys = ['createdAt', 'total'] as const
export type OrderSortKey = (typeof orderSortKeys)[number]

export const dashboardRanges = ['7d', '30d', '90d'] as const
export type DashboardRange = (typeof dashboardRanges)[number]

export const dashboardMetrics = ['revenue', 'orders'] as const
export type DashboardMetric = (typeof dashboardMetrics)[number]

export interface Customer {
  id: number
  name: string
  email: string
  country: string
  tier: CustomerTier
  status: CustomerStatus
  createdAt: string
}

export interface CustomerStats {
  ordersCount: number
  totalSpentCents: number
  lastOrderAt: string | null
}

export type CustomerWithStats = Customer & CustomerStats

export type CustomerRef = Pick<Customer, 'id' | 'name' | 'email'>

export interface OrderItem {
  sku: string
  name: string
  quantity: number
  unitPriceCents: number
}

export interface OrderEvent {
  status: OrderStatus
  at: string
}

export interface Order {
  id: number
  customerId: number
  createdAt: string
  status: OrderStatus
  items: Array<OrderItem>
  subtotalCents: number
  shippingCents: number
  totalCents: number
  events: Array<OrderEvent>
}

export interface OrderSummary {
  id: number
  createdAt: string
  status: OrderStatus
  totalCents: number
  itemCount: number
  customer: CustomerRef
}

export interface OrderDetail extends Omit<Order, 'customerId'> {
  customer: CustomerRef & Pick<Customer, 'tier' | 'country'>
}

export interface Page<T> {
  items: Array<T>
  total: number
  page: number
  pageSize: number
  pageCount: number
}
