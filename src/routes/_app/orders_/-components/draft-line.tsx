import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Control, UseFormRegisterReturn } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { TextField } from '../../../../components/form-fields'
import { CloseIcon } from '../../../../components/icons'
import { FormNumberInput } from '../../../../components/number-input'
import { propertyLabel } from '../../../../features/orders/draft'
import type { DraftForm } from '../../../../features/orders/draft'
import type { Draft } from '../../../../features/orders/api'
import type { Quote } from '../../../../features/orders/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { formatCount } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { t } from '../../../../lib/text'

interface DraftLineProps {
  line: DraftForm['lines'][number]
  /** Not before the first price comes back. */
  price: Quote['lines'][number] | undefined
  /** Of this product in the whole order, which can have it on several lines. */
  wanted: number
  control: Control<DraftForm, unknown, Draft>
  /** Of the line in the form. */
  index: number
  quantityInvalid: boolean
  note: UseFormRegisterReturn
  noteError: string | undefined
  onRemove: () => void
}

export function DraftLine({
  line,
  price,
  wanted,
  control,
  index,
  quantityInvalid,
  note,
  noteError,
  onRemove,
}: DraftLineProps) {
  const [noting, setNoting] = useState(line.note !== '')
  const item = useRef<HTMLLIElement>(null)
  const shortageId = useId()
  const available = price?.available ?? null
  const short = available !== null && wanted > available

  const openNote = () => {
    // The button goes away, so the focus has to move before the next key.
    flushSync(() => setNoting(true))
    item.current?.querySelector<HTMLInputElement>(`[name="${note.name}"]`)?.focus()
  }

  return (
    <li ref={item} className="flex flex-wrap items-center gap-3 py-3">
      <Thumbnail imageId={line.imageId} />
      <div className="min-w-24 flex-1">
        <p className="font-medium">{line.label}</p>
        {Object.entries(line.properties ?? {}).map(([name, value]) => (
          <p key={name} className="text-muted-foreground">
            {propertyLabel(name)}: {String(value)}
          </p>
        ))}
        {price && (
          <p className="text-muted-foreground">
            {t('{amount} mỗi sản phẩm', { amount: formatMoney(price.unitPrice) })}
            {price.discount > 0 && t(', giảm {amount}', { amount: formatMoney(price.discount) })}
            {available !== null && !short && t(', còn {count}', { count: formatCount(available) })}
          </p>
        )}
        <p id={shortageId} role="status" className="text-warning">
          {short &&
            (available === 0
              ? t('Đã hết hàng.')
              : t('Không đủ hàng: chỉ còn {count} tại một địa điểm.', {
                  count: formatCount(available),
                }))}
        </p>
        {!noting && (
          <Button
            variant="ghost"
            size="sm"
            className="flush-l"
            aria-label={t('Thêm ghi chú cho {name}', { name: line.label })}
            onClick={openNote}
          >
            {t('Thêm ghi chú')}
          </Button>
        )}
      </div>
      <FormNumberInput
        aria-label={t('Số lượng {name}', { name: line.label })}
        aria-describedby={short ? shortageId : undefined}
        invalid={quantityInvalid}
        align="right"
        className="w-20"
        control={control}
        name={`lines.${index}.quantity`}
      />
      <Button
        variant="ghost"
        size="sm"
        aria-label={t('Bỏ {name}', { name: line.label })}
        onClick={onRemove}
      >
        <CloseIcon />
      </Button>
      {noting && (
        <TextField
          label={t('Ghi chú cho {name}', { name: line.label })}
          placeholder={t('Ví dụ: tên cần khắc')}
          autoComplete="off"
          className="w-full"
          error={noteError}
          {...note}
        />
      )}
    </li>
  )
}
