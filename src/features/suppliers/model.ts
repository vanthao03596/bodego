import { z } from 'zod'
import { m } from '../../lib/text'

export const paymentTerms = [
  'cod',
  'on_receipt',
  'in_advance',
  'net7',
  'net15',
  'net30',
  'net45',
  'net60',
] as const
export type PaymentTerms = (typeof paymentTerms)[number]
export const paymentTermsLabels: Record<PaymentTerms, string> = {
  cod: m.suppliers_pay_on_delivery(),
  on_receipt: m.suppliers_pay_when_invoice_arrives(),
  in_advance: m.suppliers_pay_in_advance(),
  net7: m.suppliers_within_7_days(),
  net15: m.suppliers_within_15_days(),
  net30: m.suppliers_within_30_days(),
  net45: m.suppliers_within_45_days(),
  net60: m.suppliers_within_60_days(),
}

/** For a select in a form: '' stands for nothing agreed. */
export const paymentTermsOptions = [
  { value: '', label: m.suppliers_not_agreed_yet() },
  ...paymentTerms.map((value) => ({ value, label: paymentTermsLabels[value] })),
]
export const paymentTermsField = z
  .union([z.literal(''), z.enum(paymentTerms)])
  .transform((value) => value || null)

export const supplierSortKeys = ['name', 'orderCount', 'createdAt'] as const
export type SupplierSortKey = (typeof supplierSortKeys)[number]

export const supplierSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  contactName: z.string(),
  phone: z.string(),
  email: z.string(),
  address: z.string(),
  note: z.string(),
  /** For new orders. */
  paymentTerms: z.enum(paymentTerms).nullable(),
  /** New orders can only be from active ones. */
  active: z.boolean(),
  /** Without drafts. */
  orderCount: z.number().int(),
  createdAt: z.string(),
})
export type Supplier = z.infer<typeof supplierSchema>

const text = (max: number) => z.string().trim().max(max, m.enter_up_to_characters({ max }))

export const supplierFormSchema = z.object({
  name: text(200).min(1, m.suppliers_enter_suppliers_name()),
  contactName: text(100),
  phone: text(30),
  email: z.union([z.literal(''), z.email(m.enter_valid_email_address())]),
  address: text(500),
  note: text(2000),
  paymentTerms: paymentTermsField,
  active: z.boolean(),
})
export type SupplierForm = z.input<typeof supplierFormSchema>
export type SupplierInput = z.output<typeof supplierFormSchema>

export const blankSupplier: SupplierForm = {
  name: '',
  contactName: '',
  phone: '',
  email: '',
  address: '',
  note: '',
  paymentTerms: '',
  active: true,
}

export const toSupplierForm = ({
  id: _id,
  orderCount: _orderCount,
  createdAt: _createdAt,
  ...supplier
}: Supplier): SupplierForm => ({ ...supplier, paymentTerms: supplier.paymentTerms ?? '' })
