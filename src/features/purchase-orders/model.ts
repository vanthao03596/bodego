import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { dateText } from '../../lib/date-text'
import { formatCount } from '../../lib/format'
import { moneyText, optionalMoney, parseMoney, requiredMoney } from '../../lib/money'
import { numberOf, percentText, rateOf } from '../../lib/numbers'
import { variantName } from '../products/model'
import { paymentTerms, paymentTermsField } from '../suppliers/model'
import type { Supplier } from '../suppliers/model'
import { t } from '../../lib/text'

/** What happened to the goods. */
export const purchaseStatuses = ['draft', 'ordered', 'partial', 'received', 'cancelled'] as const
export type PurchaseStatus = (typeof purchaseStatuses)[number]
export const purchaseStatusLabels: Record<PurchaseStatus, string> = {
  draft: t('Nháp'),
  ordered: t('Đã đặt'),
  partial: t('Nhận một phần'),
  received: t('Đã nhận'),
  cancelled: t('Đã hủy'),
}
export const purchaseStatusTones: Record<PurchaseStatus, BadgeTone> = {
  draft: 'gray',
  ordered: 'blue',
  partial: 'amber',
  received: 'green',
  cancelled: 'gray',
}

export const chargeKinds = ['shipping', 'customs', 'insurance', 'other', 'discount'] as const
export type ChargeKind = (typeof chargeKinds)[number]
export const chargeKindLabels: Record<ChargeKind, string> = {
  shipping: t('Vận chuyển'),
  customs: t('Thuế nhập khẩu'),
  insurance: t('Bảo hiểm'),
  other: t('Chi phí khác'),
  discount: t('Giảm giá'),
}

export const purchaseSortKeys = ['createdAt', 'expectedOn', 'supplier', 'total'] as const
export type PurchaseSortKey = (typeof purchaseSortKeys)[number]

export const purchaseRowSchema = z.object({
  id: z.number().int(),
  /** "#PO12" */
  name: z.string(),
  supplier: z.string(),
  /** The location that gets the goods. */
  to: z.string(),
  reference: z.string(),
  status: z.enum(purchaseStatuses),
  /** YYYY-MM-DD */
  expectedOn: z.string().nullable(),
  quantity: z.number().int(),
  /** Into stock. Can be more than `quantity`. */
  received: z.number().int(),
  total: z.number().int(),
  createdAt: z.string(),
  /** Null: a draft. */
  orderedAt: z.string().nullable(),
})
export type PurchaseRow = z.infer<typeof purchaseRowSchema>

export const purchaseOrderSchema = purchaseRowSchema.extend({
  supplierId: z.number().int(),
  toLocationId: z.number().int(),
  note: z.string(),
  paymentTerms: z.enum(paymentTerms).nullable(),
  /** The unit costs, and so `goods`, are with VAT. If not, it comes on top of them. */
  taxIncluded: z.boolean(),
  /** VAT is part of what the goods cost, for a shop that can't deduct it. */
  taxInCost: z.boolean(),
  actor: z.string().nullable(),
  /** The goods on their way. Null for a draft. */
  transferId: z.number().int().nullable(),
  goods: z.number().int(),
  tax: z.number().int(),
  rejected: z.number().int(),
  cancelled: z.number().int(),
  lines: z.array(
    z.object({
      id: z.number().int(),
      inventoryItemId: z.number().int(),
      /** Null when the product was deleted. */
      productId: z.number().int().nullable(),
      productTitle: z.string(),
      variantTitle: z.string(),
      sku: z.string().nullable(),
      supplierSku: z.string(),
      quantity: z.number().int(),
      /** With VAT if the order has `taxIncluded`. */
      unitCost: z.number().int(),
      /** Hundredths of a percent. */
      taxRateBps: z.number(),
      subtotal: z.number().int(),
      /** With its share of the charges. */
      landedUnitCost: z.number().int(),
      received: z.number().int(),
      rejected: z.number().int(),
      cancelled: z.number().int(),
    }),
  ),
  charges: z.array(z.object({ kind: z.enum(chargeKinds), amount: z.number().int() })),
})
export type PurchaseOrder = z.infer<typeof purchaseOrderSchema>
export type PurchaseLine = PurchaseOrder['lines'][number]

/** A product that can be ordered, with how it was bought from this supplier before. */
export const purchaseItemSchema = z.object({
  /** The inventory item. */
  id: z.number().int(),
  productTitle: z.string(),
  variantTitle: z.string(),
  sku: z.string(),
  onHand: z.number().int(),
  incoming: z.number().int(),
  supplierSku: z.string(),
  unitCost: z.number().int().nullable(),
  /** Null when this supplier never sold it. */
  taxRateBps: z.number().nullable(),
  /** Whether `unitCost` is with VAT. Null when this supplier never sold it. */
  taxIncluded: z.boolean().nullable(),
})
export type PurchaseItem = z.infer<typeof purchaseItemSchema>

export const quantityField = z.string().transform((text, context) => {
  const quantity = Number(text || NaN)
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
    context.addIssue({ code: 'custom', message: t('Nhập số lượng.') })
  }
  return quantity
})
export const costField = requiredMoney
/** "8" to 800. Empty is no VAT. */
export const taxField = z.string().transform((text, context) => {
  const rate = text.trim() === '' ? 0 : (numberOf('rate', text) ?? NaN)
  if (!(rate >= 0 && rate <= 100)) {
    context.addIssue({ code: 'custom', message: t('Nhập từ 0 đến 100.') })
  }
  return rateOf(text)
})

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, t('Nhập tối đa {max} ký tự.', { max: formatCount(max) }))
const idField = (message: string) => z.coerce.number<string>().int().positive(message)

/** What can still change once it's ordered. */
export const purchaseDetailsSchema = z.object({
  reference: text(200),
  expectedOn: dateText().transform((date) => date || null),
  paymentTerms: paymentTermsField,
  note: text(2000),
})
export type PurchaseDetailsForm = z.input<typeof purchaseDetailsSchema>

export const purchaseFormSchema = purchaseDetailsSchema.extend({
  supplierId: idField(t('Chọn nhà cung cấp.')),
  toLocationId: idField(t('Chọn nơi nhận hàng.')),
  taxIncluded: z.boolean(),
  taxInCost: z.boolean(),
  lines: z
    .array(
      z
        .object({
          inventoryItemId: z.number(),
          // Only for showing the row.
          label: z.string(),
          sku: z.string(),
          supplierSku: text(100),
          quantity: quantityField,
          unitCost: costField,
          taxRate: taxField,
        })
        .transform(({ inventoryItemId, supplierSku, quantity, unitCost, taxRate }) => ({
          inventoryItemId,
          supplierSku,
          quantity,
          unitCost,
          taxRateBps: taxRate,
        })),
    )
    .min(1, t('Thêm ít nhất một sản phẩm.')),
  charges: z
    // One without an amount is none.
    .array(z.object({ kind: z.enum(chargeKinds), amount: optionalMoney }))
    .transform((charges) =>
      charges.flatMap(({ kind, amount }) => (amount ? { kind, amount } : [])),
    ),
})
export type PurchaseForm = z.input<typeof purchaseFormSchema>
export type PurchaseInput = z.output<typeof purchaseFormSchema> & {
  /** Orders it as well: it stops being a draft, and the goods are on their way. */
  place?: true
}

export const blankPurchase: PurchaseForm = {
  supplierId: '',
  toLocationId: '',
  reference: '',
  expectedOn: '',
  paymentTerms: '',
  note: '',
  taxIncluded: false,
  taxInCost: false,
  lines: [],
  charges: [],
}

export const toPurchaseDetails = (order: PurchaseOrder): PurchaseDetailsForm => ({
  reference: order.reference,
  expectedOn: order.expectedOn ?? '',
  paymentTerms: order.paymentTerms ?? '',
  note: order.note,
})

export const toPurchaseForm = (order: PurchaseOrder): PurchaseForm => ({
  ...toPurchaseDetails(order),
  supplierId: String(order.supplierId),
  toLocationId: String(order.toLocationId),
  taxIncluded: order.taxIncluded,
  taxInCost: order.taxInCost,
  lines: order.lines.map((line) => ({
    inventoryItemId: line.inventoryItemId,
    label: variantName(line.productTitle, line.variantTitle),
    sku: line.sku ?? '',
    supplierSku: line.supplierSku,
    quantity: String(line.quantity),
    unitCost: moneyText(line.unitCost),
    taxRate: percentText(line.taxRateBps),
  })),
  charges: order.charges.map(({ kind, amount }) => ({ kind, amount: moneyText(amount) })),
})

/** The same order again: with its products and supplier, as far as they're still there, but not its papers. */
export function repeatPurchase(order: PurchaseOrder, suppliers: Array<Supplier>): PurchaseForm {
  const lines = order.lines.filter(({ productId }) => productId !== null)
  return {
    ...toPurchaseForm({ ...order, lines }),
    ...(!suppliers.some(({ id }) => id === order.supplierId) && {
      supplierId: '',
      paymentTerms: '',
    }),
    reference: '',
    expectedOn: '',
    note: '',
  }
}

type LineTexts = Pick<PurchaseForm['lines'][number], 'quantity' | 'unitCost' | 'taxRate'>

/** What a line costs so far, counting as the API does. Something that's no number yet counts as zero. */
export function lineTotals({ quantity, unitCost, taxRate }: LineTexts, taxIncluded: boolean) {
  const goods = (parseMoney(unitCost) || 0) * (Number(quantity) || 0)
  const taxRateBps = rateOf(taxRate)
  return {
    goods,
    tax: Math.round((goods * taxRateBps) / (10_000 + (taxIncluded ? taxRateBps : 0))),
  }
}

/** What an item cost the last time, with or without VAT as this order wants it. */
export function lastCost({ unitCost, taxRateBps, taxIncluded }: PurchaseItem, wanted: boolean) {
  if (unitCost === null || taxRateBps === null || taxIncluded === wanted) return unitCost
  const rate = 1 + taxRateBps / 10_000
  return Math.round(wanted ? unitCost * rate : unitCost / rate)
}

export function formTotals({
  lines,
  charges,
  taxIncluded,
}: Pick<PurchaseForm, 'lines' | 'charges' | 'taxIncluded'>) {
  const each = lines.map((line) => lineTotals(line, taxIncluded))
  const goods = each.reduce((sum, line) => sum + line.goods, 0)
  const tax = each.reduce((sum, line) => sum + line.tax, 0)
  const extra = charges.reduce((sum, { kind, amount }) => {
    const value = parseMoney(amount) || 0
    return sum + (kind === 'discount' ? -value : value)
  }, 0)
  const quantity = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0)
  return { goods, tax, quantity, total: goods + (taxIncluded ? 0 : tax) + extra }
}
