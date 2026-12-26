import { CheckboxField, TextField } from '../../components/form-fields'
import type { Channel } from '../channels/api'
import type { ProductForm } from './model'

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
  return (
    <div role="group" aria-label="Kênh bán hàng" className="grid gap-3">
      <p className="text-[0.8125rem] font-medium">Kênh bán hàng</p>
      {channels.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Chưa có kênh nào.</p>
      )}
      {channels.map(({ id, name }) => {
        const chosen = value.find(({ channelId }) => channelId === id)
        return (
          <div key={id} className="grid gap-1.5">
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
            {chosen && (
              <TextField
                label={`Bán trên ${name} từ`}
                type="datetime-local"
                className="ml-6"
                hint={chosen.publishAt ? undefined : 'Để trống: bán ngay.'}
                value={chosen.publishAt}
                onChange={(event) => {
                  const publishAt = event.target.value
                  onValueChange(
                    value.map((other) => (other === chosen ? { ...other, publishAt } : other)),
                  )
                }}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
