import { useState } from 'react'
import type { Ref } from 'react'
import type { FieldErrors } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { DateField } from '../../../../components/date-field'
import { CheckboxField } from '../../../../components/form-fields'
import type { Channel } from '../../../../features/channels/api'
import type { ProductForm } from '../../../../features/products/model'
import { halfDate } from '../../../../lib/date-text'
import { m } from '../../../../lib/text'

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
    <div role="group" aria-label={m.sales_channels()} className="grid gap-2">
      <p className="text-[0.8125rem] font-medium">{m.sales_channels()}</p>
      {channels.length === 0 && (
        <p className="text-sm text-muted-foreground">{m.products_no_channels_yet()}</p>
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
                  aria-label={m.products_set_start_date_on({ name })}
                  onClick={() => setScheduling([...scheduling, id])}
                >
                  {m.products_set_start_date()}
                </Button>
              </div>
            )}
            {chosen && scheduled(id, chosen.publishAt) && (
              <DateField
                label={m.products_for_sale_on_from({ name })}
                pickedTime="00:00"
                className="mt-1.5 mb-2 ml-6"
                hint={chosen.publishAt ? undefined : m.products_leave_empty()}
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
