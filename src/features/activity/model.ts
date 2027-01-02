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
import { declineReasonLabels, reviewStatusLabels } from '../reviews/model'
import { rateBasisLabels } from '../shipping/model'
import { languageLabels } from '../regional/api'
import { specTypeLabels } from '../specs/api'
import { paymentTermsLabels } from '../suppliers/model'
import { userStatusLabels } from '../users/model'
import {
  bannerLayoutLabels,
  blockTypeLabels,
  fontPairLabels,
  linkKindLabels,
  pagePolicyLabels,
  pictureSideLabels,
  productLookLabels,
  productSourceLabels,
} from '../website/model'
import { m } from '../../lib/text'

export const activityActions = ['create', 'update', 'delete', 'publish', 'export'] as const
export type ActivityAction = (typeof activityActions)[number]
export const activityActionLabels: Record<ActivityAction, string> = {
  create: m.activity_added(),
  update: m.activity_changed(),
  delete: m.activity_deleted(),
  publish: m.activity_put_all_up_for_sale(),
  export: m.activity_exported(),
}

/** What the log is about, by the name of its collection in the API. */
const subjects = {
  products: m.noun_product,
  'price-lists': m.noun_price_list,
  discounts: m.noun_discount,
  customers: m.noun_customer,
  users: m.noun_staff_member,
  roles: m.noun_role,
  collections: m.noun_collection,
  categories: m.noun_category,
  specs: m.noun_spec,
  colors: m.noun_color,
  reviews: m.noun_review,
  images: m.noun_image,
  'image-folders': m.noun_image_folder,
  translations: m.noun_translation,
  channels: m.noun_sales_channel,
  'customer-groups': m.noun_customer_group,
  'shipping-zones': m.noun_shipping_zone,
  locations: m.noun_location,
  'tax-settings': m.noun_tax_settings,
  'payment-settings': m.noun_payment_settings,
  carriers: m.noun_carrier_connection,
  'bank-connection': m.noun_bank_connection,
  'bank-transfers': m.noun_bank_transfer,
  'regional-settings': m.noun_country_and_dates,
  'return-settings': m.noun_return_settings,
  'website-settings': m.noun_website_settings,
  'website-pages': m.noun_website_page,
  'website-articles': m.noun_article,
  suppliers: m.noun_supplier,
  'purchase-orders': m.noun_purchase_order,
  // Only exported: they have a history of their own.
  orders: m.noun_order,
  'draft-orders': m.noun_draft,
  inventory: m.noun_inventory,
  transfers: m.noun_transfer,
  reports: m.noun_report,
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
  Object.entries(subjects).map(([subject, noun]) => [subject, upperFirst(noun({ count: 2 }))]),
) as Record<ActivitySubject, string>

/** What was done, before the name of what it was done to: "Thêm sản phẩm". */
export function describeAction({ action, subject }: Pick<Activity, 'action' | 'subject'>) {
  const noun = subjects[subject as ActivitySubject] ?? (() => subject)
  return {
    create: m.activity_added_in_log({ noun: noun({ count: 1 }) }),
    update: m.activity_changed_in_log({ noun: noun({ count: 1 }) }),
    delete: m.activity_deleted_in_log({ noun: noun({ count: 1 }) }),
    publish: m.activity_sell_all_products_on({ noun: noun({ count: 1 }) }),
    export: m.activity_exported_noun({ noun: noun({ count: 2 }) }),
  }[action]
}

const fieldLabels: Record<string, string> = {
  cod: m.cash_on_delivery(),
  bankTransfer: m.bank_transfer(),
  bankName: m.activity_receiving_bank(),
  bankAccount: m.activity_receiving_account_number(),
  bankHolder: m.account_holder(),
  transferGuide: m.transfer_instructions(),
  token: m.carrier_token(),
  shopCode: m.carrier_shop_code(),
  inspection: m.carrier_before_paying(),
  length: m.carrier_length(),
  width: m.carrier_width(),
  height: m.carrier_height(),
  pickups: m.carrier_pickups(),
  automatic: m.payments_confirm_transfers_by_themselves(),
  key: m.payments_key(),
  test: m.payments_test(),
  bank: m.payments_bank(),
  account: m.activity_receiving_account_number(),
  holder: m.account_holder(),
  reports: m.payments_reported_right_away(),
  ignored: m.bank_transfers_not_for_order(),
  orderNumber: m.order(),
  'carriers.test': m.carrier_test(),
  // Returns have one of this name too.
  'payment-settings.online': m.online_payment(),
  title: m.name(),
  'images.file': m.activity_image_file(),
  'image-folders.parentId': m.activity_folder_above(),
  name: m.name(),
  translatedTitle: m.translated_name(),
  translatedDescription: m.activity_translated_description(),
  handle: m.address_on_website(),
  status: m.status(),
  description: m.description(),
  images: m.activity_images(),
  imageId: m.image(),
  imageIds: m.activity_images(),
  categoryId: m.category(),
  attributes: m.its_own_specs(),
  specs: m.specs(),
  groups: m.spec_template(),
  values: m.activity_values(),
  type: m.input_type(),
  unit: m.unit(),
  filter: m.activity_customers_can_filter_by_it(),
  text: m.activity_text(),
  number: m.number(),
  yes: m.yes_or_no(),
  options: m.activity_options(),
  hex: m.color_code(),
  hex2: m.activity_second_color_code(),
  variants: m.variants(),
  channels: m.sales_channels(),
  price: m.price(),
  compareAtPrice: m.compare_at_price(),
  unitCost: m.cost(),
  sku: 'SKU',
  weightG: m.weight_g(),
  tracked: m.track_stock(),
  requiresShipping: m.needs_shipping(),
  taxable: m.taxable(),
  oversell: m.sell_when_out_of_stock(),
  adjustmentBps: m.activity_adjustment(),
  assignments: m.applies_to(),
  prices: m.own_prices(),
  method: m.how_its_applied(),
  kind: m.type(),
  valueType: m.activity_kind_of_discount(),
  value: m.amount_off(),
  percentage: m.amount_off(),
  perItem: m.off_each_product(),
  maxDiscount: m.maximum_discount(),
  maxShippingPrice: m.activity_highest_shipping_fee_it_covers(),
  minSubtotal: m.minimum_order_value(),
  minQuantity: m.activity_minimum_quantity(),
  buysQuantity: m.activity_quantity_to_buy(),
  getsQuantity: m.activity_quantity_discounted(),
  usesPerOrder: m.uses_per_order(),
  buysAll: m.activity_buy_any_product(),
  getsAll: m.activity_discount_on_every_product(),
  usageLimit: m.total_uses(),
  oncePerCustomer: m.once_per_customer(),
  combinesProduct: m.activity_combines_with_product_discounts(),
  combinesOrder: m.activity_combines_with_order_discounts(),
  combinesShipping: m.activity_combines_with_shipping_discounts(),
  startsAt: m.start(),
  endsAt: m.end(),
  codes: m.code(),
  buys: m.activity_products_to_buy(),
  gets: m.discounted_products(),
  groupIds: m.customer_groups(),
  firstName: m.first_name(),
  lastName: m.last_name(),
  email: 'Email',
  phone: m.phone_number(),
  state: m.account(),
  acceptsMarketing: m.activity_accepts_marketing(),
  addresses: m.address(),
  role: m.role(),
  permissions: m.permissions(),
  matchType: m.activity_how_products_are_chosen(),
  conditions: m.conditions(),
  included: m.activity_products_added_by_hand(),
  excluded: m.activity_products_left_out(),
  minOrders: m.activity_minimum_number_of_orders(),
  regions: m.activity_places(),
  methods: m.ways_to_ship(),
  active: m.active(),
  rateBasis: m.how_fee_is_set(),
  freeFrom: m.free_from(),
  minDays: m.activity_days_to_deliver_from(),
  maxDays: m.activity_days_to_deliver_to(),
  rates: m.fees(),
  priority: m.activity_priority(),
  pickup: m.activity_customer_pickup(),
  contactName: m.contact_person(),
  address: m.address(),
  note: m.note(),
  paymentTerms: m.payment_terms(),
  supplier: m.supplier(),
  supplierSku: m.suppliers_code(),
  to: m.deliver_to(),
  reference: m.reference(),
  expectedOn: m.expected_date(),
  taxInCost: m.include_tax_in_cost(),
  taxRateBps: m.activity_tax_rate(),
  taxIncluded: m.purchase_prices_include_tax(),
  taxName: m.tax_name(),
  rateBps: m.activity_tax_rate(),
  categoryRates: m.activity_rates_of_categories(),
  salesIncluded: m.activity_prices_include_tax(),
  purchaseIncluded: m.purchase_prices_include_tax(),
  purchaseInCost: m.include_tax_in_cost(),
  country: m.activity_country(),
  currency: m.currency(),
  language: m.language_for_customers(),
  timezone: m.time_zone(),
  dateFormat: m.date_format(),
  timeFormat: m.time_format(),
  days: m.activity_days_to_return(),
  online: m.activity_customers_can_ask_on_website(),
  logoImageId: m.website_logo(),
  brandColor: m.website_brand_color(),
  groundColor: m.website_ground_color(),
  fonts: m.website_fonts(),
  banners: m.website_banners(),
  items: m.website_items(),
  detail: m.website_review_detail(),
  rating: m.website_review_rating(),
  video: m.website_video_link(),
  blocks: m.website_blocks(),
  collectionTitle: m.website_link_collection(),
  'website-settings.title': m.website_title(),
  'website-settings.source': m.website_products_from(),
  'website-settings.look': m.website_products_look(),
  'website-settings.count': m.website_products_count(),
  'website-settings.categories': m.categories(),
  showTitle: m.website_show_title(),
  inFooter: m.website_page_in_footer(),
  policy: m.website_policy(),
  visible: m.website_visible(),
  publishAt: m.activity_publish_at(),
  returnAt: m.activity_return_at(),
  layout: m.website_layout(),
  phoneImageId: m.website_phone_image(),
  side: m.website_side(),
  body: m.website_body(),
  button: m.website_button(),
  link: m.website_link(),
  linkTitle: m.website_leads_to(),
  html: m.website_body(),
  translatedHtml: m.activity_translated_article(),
  quantity: m.quantity(),
  lines: m.products(),
  charges: m.activity_costs_and_discounts(),
  reason: m.reason(),
  reply: m.reviews_reply(),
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
  fonts: fontPairLabels,
  layout: bannerLayoutLabels,
  link: linkKindLabels,
  source: productSourceLabels,
  look: productLookLabels,
  side: pictureSideLabels,
  policy: pagePolicyLabels,
  reason: declineReasonLabels,
}

/** Of subjects whose statuses have the same names as others. */
const statusLabels: Record<string, Record<string, string>> = {
  users: userStatusLabels,
  'purchase-orders': purchaseStatusLabels,
  reviews: reviewStatusLabels,
}

const money = new Set([
  'price',
  'compareAtPrice',
  'unitCost',
  'value',
  'maxDiscount',
  'maxShippingPrice',
  'minSubtotal',
  'freeFrom',
])

type Entry = Pick<Activity, 'subject' | 'currency' | 'currencyDigits'>

function valueText(entry: Entry, field: string, value: ActivityChange['from']) {
  if (value === null || value === undefined || value === '') return m.activity_empty()
  if (typeof value === 'boolean') return value ? m.activity_yes() : m.activity_no()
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

/** A block without a title goes by its kind. */
const itemName = ({ subject }: Entry, item: string) =>
  (subject.startsWith('website-') && (blockTypeLabels as Record<string, string>)[item]) || item

/** One line for a change: "Giá (Đỏ / M): 100.000 ₫ → 120.000 ₫". */
export function changeText(entry: Entry, { field, kind, from, to, ...change }: ActivityChange) {
  const item = itemName(entry, change.item ?? '')
  const label = fieldLabels[`${entry.subject}.${field}`] ?? fieldLabels[field] ?? field
  if (kind === 'added' || kind === 'removed') {
    const name = field === 'permissions' ? (permissionLabels[item] ?? item) : item
    return kind === 'added'
      ? m.activity_label_added_name({ label, name })
      : m.activity_label_removed_name({ label, name })
  }
  // The only variant of a product without options.
  const about = item && item !== 'Default Title' ? ` (${item.replace(' / Default Title', '')})` : ''
  if (kind === 'edited') return m.activity_label_about_edited({ label, about })
  if (from === undefined) return `${label}${about}: ${valueText(entry, field, to)}`
  return `${label}${about}: ${valueText(entry, field, from)} → ${valueText(entry, field, to)}`
}
