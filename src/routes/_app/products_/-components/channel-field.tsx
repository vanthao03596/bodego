import { useState } from 'react'

import { Button } from '../../../../components/button'
import { DateField } from '../../../../components/date-field'
import { CheckboxField } from '../../../../components/form-fields'
import type { Channel } from '../../../../features/channels/api'
import type { ProductForm } from '../../../../features/products/model'

type Channels = ProductForm['channels']

/** Where the product is sold, and from when. */
export function ChannelField({
  channels,
  value,
  onValueChange,
}: {
  channels: ReadonlyArray<Channel>
  value: Channels
  onValueChange: (value: Channels) => void
}) {
  // Most products go on sale at once, so the date has to be asked for.
  const [scheduling, setScheduling] = useState<Array<number>>([])
  const scheduled = (id: number, publishAt: string) => publishAt !== '' || scheduling.includes(id)
  return (
    <div role="group" aria-label="Kênh bán hàng" className="grid gap-2">
      <p className="text-[0.8125rem] font-medium">Kênh bán hàng</p>
      {channels.length === 0 && <p className="text-sm text-muted-foreground">Chưa có kênh nào.</p>}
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
                  aria-label={`Hẹn ngày bán trên ${name}`}
                  onClick={() => setScheduling([...scheduling, id])}
                >
                  Hẹn ngày bán
                </Button>
              </div>
            )}
            {chosen && scheduled(id, chosen.publishAt) && (
              <DateField
                label={`Bán trên ${name} từ`}
                pickedTime="00:00"
                className="mt-1.5 mb-2 ml-6"
                hint={chosen.publishAt ? undefined : 'Để trống: bán ngay.'}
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
