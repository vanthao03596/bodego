import { useState } from 'react'
import type { Ref } from 'react'
import type { FieldErrors } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { DateField } from '../../../../components/date-field'
import { CheckboxField } from '../../../../components/form-fields'
import type { Channel } from '../../../../features/channels/api'
import type { ProductForm } from '../../../../features/products/model'
import { halfDate } from '../../../../lib/date-text'
import { t } from '../../../../lib/text'

type Channels = ProductForm['channels']

/** Where the product is sold, and from when. */
export function ChannelField({
  channels,
  value,
  onValueChange,
  errors,
  ref,
}: {
  channels: ReadonlyArray<Channel>
  value: Channels
  onValueChange: (value: Channels) => void
  errors?: FieldErrors<ProductForm>['channels']
  /** The form focuses a date that it refuses. */
  ref?: Ref<{ focus: () => void }>
}) {
  // Most products go on sale at once, so the date has to be asked for.
  const [scheduling, setScheduling] = useState<Array<number>>([])
  const scheduled = (id: number, publishAt: string) => publishAt !== '' || scheduling.includes(id)
  return (
    <div role="group" aria-label={t('Kênh bán hàng')} className="grid gap-2">
      <p className="text-[0.8125rem] font-medium">{t('Kênh bán hàng')}</p>
      {channels.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('Chưa có kênh nào.')}</p>
      )}
      {channels.map(({ id, name }) => {
        const chosen = value.find(({ channelId }) => channelId === id)
        return (
          <div key={id} className="grid">
            <CheckboxField
              label={name}
              checked={chosen !== undefined}
              onCheckedChange={(checked) =>
                onValueChange(
                  checked
                    ? [...value, { channelId: id, publishAt: '' }].sort(
                        (a, b) => a.channelId - b.channelId,
                      )
                    : value.filter(({ channelId }) => channelId !== id),
                )
              }
            />
            {chosen && !scheduled(id, chosen.publishAt) && (
              <div className="ml-6">
                <Button
                  variant="ghost"
                  size="sm"
                  className="flush-l"
                  aria-label={t('Hẹn ngày bán trên {name}', { name })}
                  onClick={() => setScheduling([...scheduling, id])}
                >
                  {t('Hẹn ngày bán')}
                </Button>
              </div>
            )}
            {chosen && scheduled(id, chosen.publishAt) && (
              <DateField
                label={t('Bán trên {name} từ', { name })}
                pickedTime="00:00"
                className="mt-1.5 mb-2 ml-6"
                hint={chosen.publishAt ? undefined : t('Để trống: bán ngay.')}
                error={errors?.[value.indexOf(chosen)]?.publishAt?.message}
                ref={chosen.publishAt === halfDate ? ref : undefined}
                value={chosen.publishAt}
                onValueChange={(publishAt) =>
                  onValueChange(
                    value.map((other) => (other === chosen ? { ...other, publishAt } : other)),
                  )
                }
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
