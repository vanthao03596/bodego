import { useState } from 'react'

import { FormDialog } from '../../components/form-dialog'
import { TextareaField } from '../../components/form-fields'
import type { AddressForm } from './model'
import { parseAddress } from './vietnam'
import type { ParsedAddress, Units } from './vietnam'
import { t } from '../../lib/text'

const labels: Record<ParsedAddress['missing'][number], string> = {
  name: t('tên'),
  phone: t('số điện thoại'),
  address1: t('số nhà, đường'),
  ward: t('phường, xã'),
  city: t('tỉnh, thành phố'),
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
    [t('Người nhận'), [address.last_name, address.first_name].filter(Boolean).join(' ')],
    [t('Số điện thoại'), address.phone],
    [t('Địa chỉ'), address.address1],
    [t('Phường, xã'), address.ward],
    [t('Tỉnh, thành phố'), address.city],
  ]

  return (
    <FormDialog
      title={t('Dán từ tin nhắn')}
      submitLabel={t('Điền địa chỉ')}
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
        label={t('Tin nhắn của khách')}
        placeholder={t('Nguyễn Thị Lan 0901234567, 12 Lê Lợi, phường Sài Gòn, TP.HCM')}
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
              {t('Chưa nhận ra {parts}. Bạn có thể điền tay sau.', {
                parts: missing.map((key) => labels[key]).join('; '),
              })}
            </p>
          )}
        </div>
      )}
    </FormDialog>
  )
}
