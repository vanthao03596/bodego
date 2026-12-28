import { z } from 'zod'

import {
  formatCount,
  formatCountry,
  formatCurrency,
  formatDateTime,
  formatDay,
} from '../../lib/format'
import { formatMoneyIn } from '../../lib/money'
import { percentText } from '../../lib/numbers'
import { permissionGroups } from '../../lib/auth/permissions'
import { matchTypeLabels } from '../collections/model'
import { customerStateLabels } from '../customers/model'
import {
  discountKindLabels,
  discountMethodLabels,
  discountStatusLabels,
  valueTypeLabels,
} from '../discounts/model'
import { productStatusLabels } from '../products/model'
import { purchaseStatusLabels } from '../purchase-orders/model'
import { rateBasisLabels } from '../shipping/model'
import { languageLabels } from '../regional/api'
import { specTypeLabels } from '../specs/api'
import { paymentTermsLabels } from '../suppliers/model'
import { userStatusLabels } from '../users/model'

export const activityActions = ['create', 'update', 'delete', 'publish', 'export'] as const
export type ActivityAction = (typeof activityActions)[number]
export const activityActionLabels: Record<ActivityAction, string> = {
  create: 'Thêm',
  update: 'Sửa',
  delete: 'Xóa',
  publish: 'Đăng bán tất cả sản phẩm lên',
  export: 'Xuất file',
}

/** What the log is about, by the name of its collection in the API. */
export const activitySubjectLabels = {
  products: 'sản phẩm',
  'price-lists': 'bảng giá',
  discounts: 'khuyến mãi',
  customers: 'khách hàng',
  users: 'nhân viên',
  roles: 'vai trò',
  collections: 'bộ sưu tập',
  categories: 'danh mục',
  specs: 'thông số',
  colors: 'màu',
  channels: 'kênh bán hàng',
  'customer-groups': 'nhóm khách hàng',
  'shipping-zones': 'khu vực giao hàng',
  locations: 'địa điểm',
  'tax-settings': 'cài đặt thuế',
  'payment-settings': 'cài đặt thanh toán',
  'regional-settings': 'quốc gia và ngày giờ',
  'return-settings': 'cài đặt đổi trả',
  suppliers: 'nhà cung cấp',
  'purchase-orders': 'đơn nhập hàng',
  // Only exported: they have a history of their own.
  orders: 'đơn hàng',
  'draft-orders': 'đơn nháp',
  inventory: 'tồn kho',
  transfers: 'chuyển kho',
  reports: 'báo cáo',
}
export type ActivitySubject = keyof typeof activitySubjectLabels
export const activitySubjects = Object.keys(activitySubjectLabels) as [
  ActivitySubject,
  ...Array<ActivitySubject>,
]

/** Only what can be shown as it is. The API leaves out a null. */
const valueSchema = z.union([z.string(), z.number(), z.boolean()]).nullish()

const changeSchema = z.object({
  field: z.string(),
  /** The variant it's about, say, or what was added or removed. */
  item: z.string().optional(),
  /** `edited`: it's different now, but the log doesn't keep the values. */
  kind: z.enum(['changed', 'added', 'removed', 'edited']),
  from: valueSchema,
  to: valueSchema,
})
export type ActivityChange = z.infer<typeof changeSchema>

export const activitySchema = z.object({
  id: z.number().int(),
  createdAt: z.string(),
  actor: z.string(),
  action: z.enum(activityActions),
  subject: z.string(),
  subjectId: z.number().int().nullable(),
  title: z.string(),
  /** Of the amounts below. The shop may have changed its own since. */
  currency: z.string(),
  currencyDigits: z.number().int(),
  details: z.object({
    changes: z.array(changeSchema).optional(),
    more: z.number().int().optional(),
    rows: z.number().int().optional(),
  }),
})
export type Activity = z.infer<typeof activitySchema>

export const subjectLabel = (subject: string) =>
  activitySubjectLabels[subject as ActivitySubject] ?? subject

const fieldLabels: Record<string, string> = {
  cod: 'Trả tiền khi nhận hàng',
  bankTransfer: 'Chuyển khoản ngân hàng',
  bankName: 'Ngân hàng nhận tiền',
  bankAccount: 'Số tài khoản nhận tiền',
  bankHolder: 'Tên chủ tài khoản',
  transferGuide: 'Hướng dẫn chuyển khoản',
  // Returns have one of this name too.
  'payment-settings.online': 'Thanh toán online',
  title: 'Tên',
  name: 'Tên',
  handle: 'Đường dẫn',
  status: 'Trạng thái',
  description: 'Mô tả',
  images: 'Ảnh',
  imageId: 'Ảnh',
  categoryId: 'Danh mục',
  attributes: 'Thông số riêng',
  specs: 'Thông số',
  groups: 'Mẫu thông số',
  values: 'Giá trị',
  type: 'Cách nhập',
  unit: 'Đơn vị',
  filter: 'Khách lọc được',
  text: 'Nội dung',
  number: 'Số',
  yes: 'Có hoặc không',
  needed: 'Cần điền',
  highlight: 'Nổi bật',
  options: 'Tùy chọn',
  hex: 'Mã màu',
  hex2: 'Mã màu thứ hai',
  variants: 'Biến thể',
  channels: 'Kênh bán hàng',
  price: 'Giá',
  compareAtPrice: 'Giá so sánh',
  unitCost: 'Giá vốn',
  sku: 'SKU',
  weightG: 'Cân nặng (g)',
  tracked: 'Theo dõi tồn kho',
  requiresShipping: 'Cần giao hàng',
  taxable: 'Tính thuế',
  oversell: 'Bán khi hết hàng',
  adjustmentBps: 'Mức điều chỉnh',
  assignments: 'Áp dụng cho',
  prices: 'Giá riêng',
  minQty: 'Số lượng từ',
  method: 'Cách áp dụng',
  kind: 'Loại',
  valueType: 'Kiểu giảm',
  value: 'Mức giảm',
  percentage: 'Mức giảm',
  perItem: 'Giảm trên từng sản phẩm',
  maxShippingPrice: 'Phí giao tối đa được miễn',
  minSubtotal: 'Giá trị đơn tối thiểu',
  minQuantity: 'Số lượng tối thiểu',
  buysQuantity: 'Số lượng mua',
  getsQuantity: 'Số lượng được giảm',
  usesPerOrder: 'Số lần mỗi đơn',
  buysAll: 'Mua sản phẩm bất kỳ',
  getsAll: 'Giảm cho mọi sản phẩm',
  usageLimit: 'Tổng số lượt dùng',
  oncePerCustomer: 'Mỗi khách một lần',
  combinesProduct: 'Dùng chung với giảm giá sản phẩm',
  combinesOrder: 'Dùng chung với giảm giá đơn hàng',
  combinesShipping: 'Dùng chung với giảm phí giao hàng',
  startsAt: 'Bắt đầu',
  endsAt: 'Kết thúc',
  codes: 'Mã',
  buys: 'Sản phẩm cần mua',
  gets: 'Sản phẩm được giảm',
  groupIds: 'Nhóm khách hàng',
  firstName: 'Tên',
  lastName: 'Họ',
  email: 'Email',
  phone: 'Số điện thoại',
  state: 'Tài khoản',
  acceptsMarketing: 'Nhận quảng cáo',
  addresses: 'Địa chỉ',
  role: 'Vai trò',
  permissions: 'Quyền',
  matchType: 'Cách chọn',
  conditions: 'Điều kiện',
  included: 'Sản phẩm thêm tay',
  excluded: 'Sản phẩm loại ra',
  minOrders: 'Số đơn tối thiểu',
  regions: 'Khu vực',
  methods: 'Cách giao',
  active: 'Đang dùng',
  rateBasis: 'Cách tính phí',
  freeFrom: 'Miễn phí từ',
  minDays: 'Số ngày giao từ',
  maxDays: 'Số ngày giao đến',
  rates: 'Phí',
  priority: 'Thứ tự ưu tiên',
  pickup: 'Khách đến lấy',
  contactName: 'Người liên hệ',
  address: 'Địa chỉ',
  note: 'Ghi chú',
  paymentTerms: 'Hạn thanh toán',
  supplier: 'Nhà cung cấp',
  supplierSku: 'Mã của nhà cung cấp',
  to: 'Nhập về',
  reference: 'Mã tham chiếu',
  expectedOn: 'Ngày dự kiến',
  taxInCost: 'Tính thuế vào giá vốn',
  taxRateBps: 'Thuế suất',
  taxIncluded: 'Giá nhập đã gồm thuế',
  taxName: 'Tên thuế',
  rateBps: 'Thuế suất',
  categoryRates: 'Mức riêng của danh mục',
  salesIncluded: 'Giá bán đã gồm thuế',
  purchaseIncluded: 'Giá nhập đã gồm thuế',
  purchaseInCost: 'Tính thuế vào giá vốn',
  country: 'Nước',
  currency: 'Tiền tệ',
  language: 'Ngôn ngữ cho khách',
  timezone: 'Múi giờ',
  dateFormat: 'Kiểu ngày',
  timeFormat: 'Kiểu giờ',
  days: 'Số ngày đổi trả',
  online: 'Khách gửi yêu cầu trên trang bán hàng',
  quantity: 'Số lượng',
  lines: 'Sản phẩm',
  charges: 'Chi phí và giảm giá',
}

const permissionLabels = Object.assign(
  {},
  ...permissionGroups.map(({ permissions }) => permissions),
) as Record<string, string>

const valueLabels: Record<string, Record<string, string>> = {
  status: { ...discountStatusLabels, ...productStatusLabels },
  method: discountMethodLabels,
  kind: discountKindLabels,
  type: specTypeLabels,
  valueType: valueTypeLabels,
  state: customerStateLabels,
  matchType: matchTypeLabels,
  rateBasis: rateBasisLabels,
  paymentTerms: paymentTermsLabels,
  language: languageLabels,
}

/** Of subjects whose statuses have the same names as others. */
const statusLabels: Record<string, Record<string, string>> = {
  users: userStatusLabels,
  'purchase-orders': purchaseStatusLabels,
}

const money = new Set([
  'price',
  'compareAtPrice',
  'unitCost',
  'value',
  'maxShippingPrice',
  'minSubtotal',
  'freeFrom',
])

type Entry = Pick<Activity, 'subject' | 'currency' | 'currencyDigits'>

function valueText(entry: Entry, field: string, value: ActivityChange['from']) {
  if (value === null || value === undefined || value === '') return 'trống'
  if (typeof value === 'boolean') return value ? 'có' : 'không'
  if (typeof value === 'number') {
    if (['percentage', 'adjustmentBps', 'taxRateBps', 'rateBps'].includes(field))
      return `${percentText(value)}%`
    return money.has(field) ? formatMoneyIn(entry, value) : formatCount(value)
  }
  if (field.endsWith('At')) return formatDateTime(value)
  if (field === 'expectedOn') return formatDay(value)
  if (field === 'country') return formatCountry(value)
  if (field === 'currency') return formatCurrency(value)
  const labels = (field === 'status' && statusLabels[entry.subject]) || valueLabels[field]
  return labels?.[value] ?? value
}

/** One line for a change: "Giá (Đỏ / M): 100.000 ₫ → 120.000 ₫". */
export function changeText(entry: Entry, { field, item, kind, from, to }: ActivityChange) {
  const label = fieldLabels[`${entry.subject}.${field}`] ?? fieldLabels[field] ?? field
  if (kind === 'added' || kind === 'removed') {
    const name = field === 'permissions' ? (permissionLabels[item ?? ''] ?? item) : item
    return `${label}: ${kind === 'added' ? 'thêm' : 'bỏ'} ${name}`
  }
  // The only variant of a product without options.
  const about = item && item !== 'Default Title' ? ` (${item.replace(' / Default Title', '')})` : ''
  if (kind === 'edited') return `${label}${about}: đã sửa`
  if (from === undefined) return `${label}${about}: ${valueText(entry, field, to)}`
  return `${label}${about}: ${valueText(entry, field, from)} → ${valueText(entry, field, to)}`
}
