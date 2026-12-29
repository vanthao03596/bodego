import { z } from 'zod'

import {
  formatCount,
  formatCountry,
  formatCurrency,
  formatDateTime,
  formatDay,
  upperFirst,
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
import { t } from '../../lib/text'

export const activityActions = ['create', 'update', 'delete', 'publish', 'export'] as const
export type ActivityAction = (typeof activityActions)[number]
export const activityActionLabels: Record<ActivityAction, string> = {
  create: t('Thêm // in the log'),
  update: t('Sửa // in the log'),
  delete: t('Xóa // in the log'),
  publish: t('Đăng bán tất cả'),
  export: t('Xuất file // in the log'),
}

/** What the log is about, by the name of its collection in the API. */
const subjects = {
  products: t('sản phẩm // noun'),
  'price-lists': t('bảng giá // noun'),
  discounts: t('khuyến mãi // noun'),
  customers: t('khách hàng // noun'),
  users: t('nhân viên // noun'),
  roles: t('vai trò // noun'),
  collections: t('bộ sưu tập // noun'),
  categories: t('danh mục // noun'),
  specs: t('thông số // noun'),
  colors: t('màu // noun'),
  translations: t('bản dịch // noun'),
  channels: t('kênh bán hàng // noun'),
  'customer-groups': t('nhóm khách hàng // noun'),
  'shipping-zones': t('khu vực giao hàng // noun'),
  locations: t('địa điểm // noun'),
  'tax-settings': t('cài đặt thuế // noun'),
  'payment-settings': t('cài đặt thanh toán // noun'),
  'regional-settings': t('quốc gia và ngày giờ // noun'),
  'return-settings': t('cài đặt đổi trả // noun'),
  suppliers: t('nhà cung cấp // noun'),
  'purchase-orders': t('đơn nhập hàng // noun'),
  // Only exported: they have a history of their own.
  orders: t('đơn hàng // noun'),
  'draft-orders': t('đơn nháp // noun'),
  inventory: t('tồn kho // noun'),
  transfers: t('chuyển kho // noun'),
  reports: t('báo cáo // noun'),
}
export type ActivitySubject = keyof typeof subjects
export const activitySubjects = Object.keys(subjects) as [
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

/** To choose what the log is about. */
export const activitySubjectLabels = Object.fromEntries(
  Object.entries(subjects).map(([subject, noun]) => [subject, upperFirst(t('{noun}', { noun }))]),
) as typeof subjects

/** What was done, before the name of what it was done to: "Thêm sản phẩm". */
export function describeAction({ action, subject }: Pick<Activity, 'action' | 'subject'>) {
  const noun = subjects[subject as ActivitySubject] ?? subject
  return {
    create: t('Thêm {noun} // in the log', { noun }),
    update: t('Sửa {noun} // in the log', { noun }),
    delete: t('Xóa {noun} // in the log', { noun }),
    publish: t('Đăng bán tất cả sản phẩm lên {noun}', { noun }),
    export: t('Xuất file {noun}', { noun }),
  }[action]
}

const fieldLabels: Record<string, string> = {
  cod: t('Trả tiền khi nhận hàng'),
  bankTransfer: t('Chuyển khoản ngân hàng'),
  bankName: t('Ngân hàng nhận tiền'),
  bankAccount: t('Số tài khoản nhận tiền'),
  bankHolder: t('Tên chủ tài khoản'),
  transferGuide: t('Hướng dẫn chuyển khoản'),
  // Returns have one of this name too.
  'payment-settings.online': t('Thanh toán online'),
  title: t('Tên'),
  name: t('Tên'),
  translatedTitle: t('Tên đã dịch'),
  translatedDescription: t('Mô tả đã dịch'),
  handle: t('Đường dẫn'),
  status: t('Trạng thái'),
  description: t('Mô tả'),
  images: t('Ảnh'),
  imageId: t('Ảnh // one'),
  categoryId: t('Danh mục // one'),
  attributes: t('Thông số riêng'),
  specs: t('Thông số'),
  groups: t('Mẫu thông số'),
  values: t('Giá trị // of a spec'),
  type: t('Cách nhập'),
  unit: t('Đơn vị'),
  filter: t('Khách lọc được'),
  text: t('Nội dung'),
  number: t('Số'),
  yes: t('Có hoặc không'),
  needed: t('Cần điền'),
  highlight: t('Nổi bật'),
  options: t('Tùy chọn'),
  hex: t('Mã màu'),
  hex2: t('Mã màu thứ hai'),
  variants: t('Biến thể'),
  channels: t('Kênh bán hàng'),
  price: t('Giá'),
  compareAtPrice: t('Giá so sánh'),
  unitCost: t('Giá vốn'),
  sku: 'SKU',
  weightG: t('Cân nặng (g)'),
  tracked: t('Theo dõi tồn kho'),
  requiresShipping: t('Cần giao hàng'),
  taxable: t('Tính thuế'),
  oversell: t('Bán khi hết hàng'),
  adjustmentBps: t('Mức điều chỉnh'),
  assignments: t('Áp dụng cho'),
  prices: t('Giá riêng'),
  minQty: t('Số lượng từ'),
  method: t('Cách áp dụng'),
  kind: t('Loại'),
  valueType: t('Kiểu giảm'),
  value: t('Mức giảm'),
  percentage: t('Mức giảm'),
  perItem: t('Giảm trên từng sản phẩm'),
  maxShippingPrice: t('Phí giao tối đa được miễn'),
  minSubtotal: t('Giá trị đơn tối thiểu'),
  minQuantity: t('Số lượng tối thiểu'),
  buysQuantity: t('Số lượng mua'),
  getsQuantity: t('Số lượng được giảm'),
  usesPerOrder: t('Số lần mỗi đơn'),
  buysAll: t('Mua sản phẩm bất kỳ'),
  getsAll: t('Giảm cho mọi sản phẩm'),
  usageLimit: t('Tổng số lượt dùng'),
  oncePerCustomer: t('Mỗi khách một lần'),
  combinesProduct: t('Dùng chung với giảm giá sản phẩm'),
  combinesOrder: t('Dùng chung với giảm giá đơn hàng'),
  combinesShipping: t('Dùng chung với giảm phí giao hàng'),
  startsAt: t('Bắt đầu'),
  endsAt: t('Kết thúc'),
  codes: t('Mã'),
  buys: t('Sản phẩm cần mua'),
  gets: t('Sản phẩm được giảm'),
  groupIds: t('Nhóm khách hàng'),
  firstName: t('Tên // of a person'),
  lastName: t('Họ'),
  email: 'Email',
  phone: t('Số điện thoại'),
  state: t('Tài khoản'),
  acceptsMarketing: t('Nhận quảng cáo'),
  addresses: t('Địa chỉ'),
  role: t('Vai trò // one'),
  permissions: t('Quyền'),
  matchType: t('Cách chọn'),
  conditions: t('Điều kiện'),
  included: t('Sản phẩm thêm tay'),
  excluded: t('Sản phẩm loại ra'),
  minOrders: t('Số đơn tối thiểu'),
  regions: t('Khu vực // where a zone delivers'),
  methods: t('Cách giao'),
  active: t('Đang dùng'),
  rateBasis: t('Cách tính phí'),
  freeFrom: t('Miễn phí từ'),
  minDays: t('Số ngày giao từ'),
  maxDays: t('Số ngày giao đến'),
  rates: t('Phí'),
  priority: t('Thứ tự ưu tiên'),
  pickup: t('Khách đến lấy'),
  contactName: t('Người liên hệ'),
  address: t('Địa chỉ'),
  note: t('Ghi chú'),
  paymentTerms: t('Hạn thanh toán'),
  supplier: t('Nhà cung cấp // one'),
  supplierSku: t('Mã của nhà cung cấp'),
  to: t('Nhập về'),
  reference: t('Mã tham chiếu'),
  expectedOn: t('Ngày dự kiến'),
  taxInCost: t('Tính thuế vào giá vốn'),
  taxRateBps: t('Thuế suất'),
  taxIncluded: t('Giá nhập đã gồm thuế'),
  taxName: t('Tên thuế'),
  rateBps: t('Thuế suất'),
  categoryRates: t('Mức riêng của danh mục'),
  salesIncluded: t('Giá bán đã gồm thuế'),
  purchaseIncluded: t('Giá nhập đã gồm thuế'),
  purchaseInCost: t('Tính thuế vào giá vốn'),
  country: t('Nước'),
  currency: t('Tiền tệ'),
  language: t('Ngôn ngữ cho khách'),
  timezone: t('Múi giờ'),
  dateFormat: t('Kiểu ngày'),
  timeFormat: t('Kiểu giờ'),
  days: t('Số ngày đổi trả'),
  online: t('Khách gửi yêu cầu trên trang bán hàng'),
  quantity: t('Số lượng'),
  lines: t('Sản phẩm'),
  charges: t('Chi phí và giảm giá'),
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
  if (value === null || value === undefined || value === '') return t('trống')
  if (typeof value === 'boolean') return value ? t('có') : t('không')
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
export function changeText(entry: Entry, { field, item = '', kind, from, to }: ActivityChange) {
  const label = fieldLabels[`${entry.subject}.${field}`] ?? fieldLabels[field] ?? field
  if (kind === 'added' || kind === 'removed') {
    const name = field === 'permissions' ? (permissionLabels[item] ?? item) : item
    return kind === 'added'
      ? t('{label}: thêm {name}', { label, name })
      : t('{label}: bỏ {name}', { label, name })
  }
  // The only variant of a product without options.
  const about = item && item !== 'Default Title' ? ` (${item.replace(' / Default Title', '')})` : ''
  if (kind === 'edited') return t('{label}{about}: đã sửa', { label, about })
  if (from === undefined) return `${label}${about}: ${valueText(entry, field, to)}`
  return `${label}${about}: ${valueText(entry, field, from)} → ${valueText(entry, field, to)}`
}
