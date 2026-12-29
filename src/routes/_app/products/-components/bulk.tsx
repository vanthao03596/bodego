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
import { formatCount } from '../../../../lib/format'
import type { BulkSelection } from '../../../../lib/use-list-selection'
import { errorMessage } from '../../../../lib/utils'
import { t } from '../../../../lib/text'

const changed = (count: number) => t('Đã cập nhật {count} sản phẩm.', { count: formatCount(count) })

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
  const changeStatus = (next: ProductStatus) =>
    change.mutate(
      { productIds: ids, status: next },
      {
        onSuccess: (result) => {
          toast.success(changed(result.changed))
          onClear()
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    )
  const dialog = {
    ids: open?.ids ?? [],
    onClose: () => setOpen(null),
    onDone: () => {
      setOpen(null)
      onClear()
    },
  }
  return (
    <>
      {ids.length > 0 && (
        <SelectionBar noun={t('sản phẩm // noun')} count={ids.length} more={more} onClear={onClear}>
          <Menu>
            <MenuTrigger disabled={change.isPending}>{t('Đổi trạng thái')}</MenuTrigger>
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
          <Button onClick={() => setOpen({ name: 'category', ids })}>{t('Đổi danh mục')}</Button>
          <Button onClick={() => setOpen({ name: 'channel', ids })}>{t('Kênh bán hàng')}</Button>
        </SelectionBar>
      )}
      {confirming && (
        <ConfirmManyDialog
          title={t('Đổi {count} sản phẩm thành {status}?', {
            count: formatCount(ids.length),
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
  onDone: () => void
  onClose: () => void
}

function CategoryDialog({ ids, onDone, onClose }: BulkDialogProps) {
  const { data: categories } = useQuery(allCategoriesQuery)
  const [category, setCategory] = useState('')
  const change = useMutation(changeProducts())
  return (
    <FormDialog
      title={t('Đổi danh mục của {count} sản phẩm', { count: formatCount(ids.length) })}
      submitLabel={t('Lưu')}
      pending={change.isPending}
      error={change.error}
      disabled={category === ''}
      onSubmit={() =>
        change.mutate(
          { productIds: ids, categoryId: category === 'none' ? null : Number(category) },
          {
            onSuccess: (result) => {
              toast.success(changed(result.changed))
              onDone()
            },
          },
        )
      }
      onClose={onClose}
    >
      <SelectField
        label={t('Danh mục // one')}
        options={[
          { value: '', label: t('Chọn danh mục'), disabled: true },
          { value: 'none', label: t('Không có danh mục') },
          ...recordOptions(categories?.items ?? []),
        ]}
        value={category}
        onValueChange={setCategory}
      />
    </FormDialog>
  )
}

const channelChanges = ['add', 'remove'] as const
const channelChangeLabels = { add: t('Bán trên kênh này'), remove: t('Ngừng bán trên kênh này') }

function ChannelDialog({ ids, onDone, onClose }: BulkDialogProps) {
  const { data: channels } = useQuery(allChannelsQuery)
  const [what, setWhat] = useState<(typeof channelChanges)[number]>('add')
  const [channel, setChannel] = useState('')
  const change = useMutation(changeProducts())
  return (
    <FormDialog
      title={t('Kênh bán hàng của {count} sản phẩm', { count: formatCount(ids.length) })}
      submitLabel={t('Lưu')}
      pending={change.isPending}
      error={change.error}
      disabled={channel === ''}
      onSubmit={() =>
        change.mutate(
          {
            productIds: ids,
            [what === 'add' ? 'addChannelId' : 'removeChannelId']: Number(channel),
          },
          {
            onSuccess: (result) => {
              toast.success(changed(result.changed))
              onDone()
            },
          },
        )
      }
      onClose={onClose}
    >
      <SelectField
        label={t('Kênh')}
        options={[
          { value: '', label: t('Chọn kênh'), disabled: true },
          ...recordOptions(channels?.items ?? []),
        ]}
        value={channel}
        onValueChange={setChannel}
      />
      <ChoiceField
        label={t('Thay đổi')}
        hint={
          what === 'add'
            ? t('Bán ngay từ bây giờ, kể cả sản phẩm đang hẹn ngày. Các kênh khác giữ nguyên.')
            : t('Các kênh khác giữ nguyên.')
        }
        options={channelChanges}
        labels={channelChangeLabels}
        value={what}
        onValueChange={(next) => next && setWhat(next)}
      />
    </FormDialog>
  )
}
