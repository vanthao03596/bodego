import { useState } from 'react'

import { FormDialog } from '../../components/form-dialog'
import { TextareaField } from '../../components/form-fields'
import type { AddressForm } from './model'
import { parseAddress } from './vietnam'
import type { ParsedAddress, Units } from './vietnam'
import { m } from '../../lib/text'

const labels: Record<ParsedAddress['missing'][number], string> = {
  name: m.customers_name(),
  phone: m.customers_phone_number(),
  address1: m.customers_street_address(),
  ward: m.customers_ward_inline(),
  city: m.customers_province_or_city_inline(),
}

/** Fills in an address from the message a customer sent. */
export function PasteDialog({
  units,
  onFill,
  onClose,
}: {
  units: Units
  onFill: (address: Partial<AddressForm>) => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const { address, missing } = parseAddress(units, text)
  const empty = !text.trim()
  const rows = [
    [m.recipient(), [address.last_name, address.first_name].filter(Boolean).join(' ')],
    [m.phone_number(), address.phone],
    [m.address(), address.address1],
    [m.customers_ward(), address.ward],
    [m.customers_province_or_city(), address.city],
  ]

  return (
    <FormDialog
      title={m.customers_paste_from_message()}
      submitLabel={m.customers_fill_in_address()}
      wide
      pending={false}
      error={null}
      disabled={empty}
      onSubmit={() => {
        const { address1, ward, city, ...person } = address
        // Without an address in the message, the one they typed stays.
        onFill(address1 || ward || city ? address : person)
        onClose()
      }}
      onClose={onClose}
    >
      <TextareaField
        label={m.customers_message_from_customer()}
        placeholder={m.customers_paste_example()}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {!empty && (
        <div aria-live="polite" className="grid gap-3 text-sm">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words">{value || '–'}</dd>
              </div>
            ))}
          </dl>
          {missing.length > 0 && (
            <p className="text-warning">
              {m.customers_not_recognized({ parts: missing.map((key) => labels[key]).join('; ') })}
            </p>
          )}
        </div>
      )}
    </FormDialog>
  )
}
