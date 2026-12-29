import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { FormDialog } from '../../../../components/form-dialog'
import { ChoiceField, SelectField, recordOptions } from '../../../../components/form-fields'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../../components/menu'
import { ConfirmManyDialog, SelectionBar } from '../../../../components/selection-bar'
import { toast } from '../../../../components/toaster'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { allChannelsQuery } from '../../../../features/channels/api'
import { changeProducts } from '../../../../features/products/api'
import { productStatusLabels, productStatuses } from '../../../../features/products/model'
import type { ProductStatus } from '../../../../features/products/model'
import { counted } from '../../../../lib/format'
import type { BulkSelection } from '../../../../lib/use-list-selection'
import { errorMessage } from '../../../../lib/utils'
import { m } from '../../../../lib/text'

/** What can be done to the selected products. */
export function BulkBar({
  ids,
  selection: { clear: onClear, more, beyondPage },
}: {
  ids: Array<number>
  selection: BulkSelection
}) {
  // The dialog keeps its products: a change can take them off the list behind it.
  const [open, setOpen] = useState<{ name: 'category' | 'channel'; ids: Array<number> } | null>(
    null,
  )
  const [confirming, setConfirming] = useState<ProductStatus | null>(null)
  const change = useMutation(changeProducts())
  const onDone = ({ changed }: { changed: number }) => {
    toast.success(m.products_updated_products({ count: counted(changed) }))
    setOpen(null)
    onClear()
  }
  const changeStatus = (next: ProductStatus) =>
    change.mutate(
      { productIds: ids, status: next },
      {
        onSuccess: onDone,
        onError: (error) => toast.error(errorMessage(error)),
      },
    )
  const dialog = { ids: open?.ids ?? [], onDone, onClose: () => setOpen(null) }
  return (
    <>
      {ids.length > 0 && (
        <SelectionBar noun={m.noun_product} count={ids.length} more={more} onClear={onClear}>
          <Menu>
            <MenuTrigger disabled={change.isPending}>{m.products_change_status()}</MenuTrigger>
            <MenuContent>
              {productStatuses.map((status) => (
                <MenuItem
                  key={status}
                  value={status}
                  onSelect={() => (beyondPage ? setConfirming(status) : changeStatus(status))}
                >
                  {productStatusLabels[status]}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
          <Button onClick={() => setOpen({ name: 'category', ids })}>
            {m.products_change_category()}
          </Button>
          <Button onClick={() => setOpen({ name: 'channel', ids })}>{m.sales_channels()}</Button>
        </SelectionBar>
      )}
      {confirming && (
        <ConfirmManyDialog
          title={m.products_change_products_to({
            count: counted(ids.length),
            status: productStatusLabels[confirming],
          })}
          onConfirm={() => changeStatus(confirming)}
          onClose={() => setConfirming(null)}
        />
      )}
      {open?.name === 'category' && <CategoryDialog {...dialog} />}
      {open?.name === 'channel' && <ChannelDialog {...dialog} />}
    </>
  )
}

interface BulkDialogProps {
  ids: Array<number>
  onDone: (result: { changed: number }) => void
  onClose: () => void
}

function CategoryDialog({ ids, onDone, onClose }: BulkDialogProps) {
  const { data: categories } = useQuery(allCategoriesQuery)
  const [category, setCategory] = useState('')
  const change = useMutation(changeProducts())
  return (
    <FormDialog
      title={m.products_change_category_of_products({ count: counted(ids.length) })}
      submitLabel={m.save()}
      pending={change.isPending}
      error={change.error}
      disabled={category === ''}
      onSubmit={() =>
        change.mutate(
          { productIds: ids, categoryId: category === 'none' ? null : Number(category) },
          { onSuccess: onDone },
        )
      }
      onClose={onClose}
    >
      <SelectField
        label={m.category()}
        options={[
          { value: '', label: m.products_choose_category(), disabled: true },
          { value: 'none', label: m.products_no_category() },
          ...recordOptions(categories?.items ?? []),
        ]}
        value={category}
        onValueChange={setCategory}
      />
    </FormDialog>
  )
}

const channelChanges = ['add', 'remove'] as const
const channelChangeLabels = {
  add: m.products_sell_on_this_channel(),
  remove: m.products_stop_selling_on_this_channel(),
}

function ChannelDialog({ ids, onDone, onClose }: BulkDialogProps) {
  const { data: channels } = useQuery(allChannelsQuery)
  const [what, setWhat] = useState<(typeof channelChanges)[number]>('add')
  const [channel, setChannel] = useState('')
  const change = useMutation(changeProducts())
  return (
    <FormDialog
      title={m.products_sales_channels_of_products({ count: counted(ids.length) })}
      submitLabel={m.save()}
      pending={change.isPending}
      error={change.error}
      disabled={channel === ''}
      onSubmit={() =>
        change.mutate(
          {
            productIds: ids,
            [what === 'add' ? 'addChannelId' : 'removeChannelId']: Number(channel),
          },
          { onSuccess: onDone },
        )
      }
      onClose={onClose}
    >
      <SelectField
        label={m.channel_short()}
        options={[
          { value: '', label: m.products_choose_channels(), disabled: true },
          ...recordOptions(channels?.items ?? []),
        ]}
        value={channel}
        onValueChange={setChannel}
      />
      <ChoiceField
        label={m.change()}
        hint={
          what === 'add' ? m.products_for_sale_from_now() : m.products_other_channels_stay_as_they()
        }
        options={channelChanges}
        labels={channelChangeLabels}
        value={what}
        onValueChange={(next) => next && setWhat(next)}
      />
    </FormDialog>
  )
}
