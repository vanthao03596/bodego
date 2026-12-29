import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { AreaLink } from '../../components/links'
import { Button } from '../../components/button'
import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import { SimpleList } from '../../components/simple-list'
import { toast } from '../../components/toaster'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import {
  allChannelsQuery,
  channelFormSchema,
  channelsResource,
  publishAll,
} from '../../features/channels/api'
import type { Channel } from '../../features/channels/api'
import { useCan } from '../../lib/auth/auth'
import { formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { errorMessage } from '../../lib/utils'
import { t } from '../../lib/text'

export const Route = createFileRoute('/_app/channels')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allChannelsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Kênh bán hàng')) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: ChannelsPage,
})

function ChannelsPage() {
  const { data } = useSuspenseQuery(allChannelsQuery)
  return (
    <SimpleList
      needs={{ edit: 'settings.edit', remove: 'settings.edit' }}
      title={t('Kênh bán hàng')}
      description={t(
        'Nơi bạn bán hàng. Trang của từng sản phẩm cho biết sản phẩm bán trên kênh nào.',
      )}
      noun={t('kênh // noun')}
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: t('Tên'),
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        {
          id: 'productCount',
          header: t('Sản phẩm đang bán'),
          cell: (channel) => (
            <span className="inline-flex items-center gap-3">
              <AreaLink
                needs="products.view"
                to="/products"
                search={{ channelId: channel.id, status: ['active'] }}
                aria-label={t('{count} sản phẩm trên {name}', {
                  count: formatCount(channel.productCount),
                  name: channel.name,
                })}
              >
                {formatCount(channel.productCount)}
              </AreaLink>
              <PublishAllButton channel={channel} />
            </span>
          ),
        },
      ]}
      remove={channelsResource.mutations.remove}
      deleteDescription={t(
        'Bảng giá của kênh này sẽ không còn áp dụng. Không xóa được kênh đã có đơn hàng.',
      )}
      form={(channel, onClose) => <ChannelDialog channel={channel} onClose={onClose} />}
    />
  )
}

function PublishAllButton({ channel }: { channel: Channel }) {
  const publish = useMutation(publishAll(channel.id))
  if (!useCan('products.edit')) return null
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={t('Thêm mọi sản phẩm đang bán vào {name}', { name: channel.name })}
      disabled={publish.isPending}
      onClick={() =>
        publish.mutate(undefined, {
          onSuccess: ({ productCount }) =>
            toast.success(
              t('{count} sản phẩm đang bán trên {name}.', {
                count: formatCount(productCount),
                name: channel.name,
              }),
            ),
          onError: (error) => toast.error(errorMessage(error)),
        })
      }
    >
      {t('Thêm tất cả')}
    </Button>
  )
}

function ChannelDialog({ channel, onClose }: { channel: Channel | null; onClose: () => void }) {
  const create = useMutation(channelsResource.mutations.create())
  const update = useMutation(channelsResource.mutations.update(channel?.id ?? 0))
  const save = channel ? update : create
  const done = {
    onSuccess: ({ name }: Channel) => {
      onClose()
      toast.success(t('Đã lưu {name}.', { name }))
    },
  }
  const {
    register,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: channelFormSchema,
    values: { name: channel?.name ?? '' },
    serverError: save.error,
    onSubmit: (values, changes) =>
      channel ? update.mutate(changes, done) : create.mutate(values, done),
  })

  return (
    <FormDialog
      title={channel ? t('Sửa kênh') : t('Thêm kênh')}
      submitLabel={t('Lưu')}
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={t('Tên')}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
    </FormDialog>
  )
}
