import { z } from 'zod'
import { t } from '../../lib/text'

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
  cod: t('Trả khi giao hàng'),
  on_receipt: t('Trả khi nhận hóa đơn'),
  in_advance: t('Trả trước'),
  net7: t('Trong 7 ngày'),
  net15: t('Trong 15 ngày'),
  net30: t('Trong 30 ngày'),
  net45: t('Trong 45 ngày'),
  net60: t('Trong 60 ngày'),
}

/** For a select in a form: '' stands for nothing agreed. */
export const paymentTermsOptions = [
  { value: '', label: t('Chưa thỏa thuận') },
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

const text = (max: number) => z.string().trim().max(max, t('Nhập tối đa {max} ký tự.', { max }))

export const supplierFormSchema = z.object({
  name: text(200).min(1, t('Nhập tên nhà cung cấp.')),
  contactName: text(100),
  phone: text(30),
  email: z.union([z.literal(''), z.email(t('Nhập địa chỉ email hợp lệ.'))]),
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
