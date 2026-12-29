import { useMutation } from '@tanstack/react-query'

import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import type { QuickCreate } from '../../components/quick-create'
import { toast } from '../../components/toaster'
import { useZodForm } from '../../lib/use-zod-form'
import { splitName } from './address'
import { customersResource } from './api'
import { customerFormSchema, customerName } from './model'
import type { Customer, CustomerForm } from './model'
import { nameFields } from './name-fields'
import { t } from '../../lib/text'

/** Puts what was searched for in the field it looks like. */
export function guessCustomer(text: string): CustomerForm {
  const blank: CustomerForm = {
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    state: 'guest',
    acceptsMarketing: false,
    groupIds: [],
    addresses: [],
  }
  if (text.includes('@')) return { ...blank, email: text }
  if (/^[+\d][\d\s.()-]*$/.test(text)) return { ...blank, phone: text }
  // "Nguyễn Văn" "An" in Vietnam, "Mary Ann" "Smith" in the United States.
  const { first, last } = splitName(text)
  return { ...blank, firstName: first, lastName: last }
}

/** A new customer, with only what an order needs. The rest is on the customer's page. */
function CustomerDialog({
  text,
  onClose,
  onSaved,
}: {
  text: string
  onClose: () => void
  onSaved: (customer: Customer) => void
}) {
  const create = useMutation(customersResource.mutations.create())
  const {
    register,
    submit,
    formState: { errors },
  } = useZodForm({
    schema: customerFormSchema,
    values: guessCustomer(text),
    serverError: create.error,
    onSubmit: (values) =>
      create.mutate(values, {
        onSuccess: (saved) => {
          onClose()
          onSaved(saved)
          toast.success(t('Đã tạo {name}.', { name: customerName(saved) }))
        },
      }),
  })

  return (
    <FormDialog
      title={t('Thêm khách hàng')}
      submitLabel={t('Tạo và chọn')}
      pending={create.isPending}
      error={create.error}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {nameFields().map(({ part, label }) => (
          <TextField
            key={part}
            label={label}
            autoComplete="off"
            error={errors[`${part}Name`]?.message}
            {...register(`${part}Name`)}
          />
        ))}
      </div>
      <TextField
        label={t('Số điện thoại')}
        type="tel"
        autoComplete="off"
        error={errors.phone?.message}
        {...register('phone')}
      />
      <TextField
        label="Email"
        type="email"
        autoComplete="off"
        error={errors.email?.message}
        {...register('email')}
      />
    </FormDialog>
  )
}

/** For a picker of customers. */
export const createCustomer: QuickCreate<Customer> = {
  noun: t('khách hàng // noun'),
  dialog: (props) => <CustomerDialog {...props} />,
}
