import { useState } from 'react'

import { FormDialog } from '../../components/form-dialog'
import { TextareaField } from '../../components/form-fields'
import type { AddressForm } from './model'
import { parseAddress } from './vietnam'
import type { ParsedAddress, Units } from './vietnam'

const labels: Record<ParsedAddress['missing'][number], string> = {
  name: 'tên',
  phone: 'số điện thoại',
  address1: 'số nhà, đường',
  ward: 'phường, xã',
  city: 'tỉnh, thành phố',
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
    ['Người nhận', [address.last_name, address.first_name].filter(Boolean).join(' ')],
    ['Số điện thoại', address.phone],
    ['Địa chỉ', address.address1],
    ['Phường, xã', address.ward],
    ['Tỉnh, thành phố', address.city],
  ]

  return (
    <FormDialog
      title="Dán từ tin nhắn"
      submitLabel="Điền địa chỉ"
      wide
      pending={false}
      error={null}
      disabled={empty}
      onSubmit={() => {
        if (empty) return
        onFill(address)
        onClose()
      }}
      onClose={onClose}
    >
      <TextareaField
        label="Tin nhắn của khách"
        placeholder="Nguyễn Thị Lan 0901234567, 12 Lê Lợi, phường Sài Gòn, TP.HCM"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {!empty && (
        <div aria-live="polite" className="grid gap-3 text-sm">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-gray-600 dark:text-gray-400">{label}</dt>
                <dd className="break-words">{value || '–'}</dd>
              </div>
            ))}
          </dl>
          {missing.length > 0 && (
            <p className="text-amber-800 dark:text-amber-400">
              Chưa nhận ra {missing.map((key) => labels[key]).join('; ')}. Bạn có thể điền tay sau.
            </p>
          )}
        </div>
      )}
    </FormDialog>
  )
}
