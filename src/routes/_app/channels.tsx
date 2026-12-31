import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { AreaLink } from '../../components/links'
import { Button } from '../../components/button'
import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import { SimpleList, nameColumn } from '../../components/simple-list'
import { toast } from '../../components/toaster'
import { Badge, ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import {
  allChannelsQuery,
  channelFormSchema,
  channelsResource,
  publishAll,
} from '../../features/channels/api'
import type { Channel } from '../../features/channels/api'
import { useCan } from '../../lib/auth/auth'
import { counted, formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { errorMessage } from '../../lib/utils'
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/channels')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allChannelsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.sales_channels()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: ChannelsPage,
})

function ChannelsPage() {
  const { data } = useSuspenseQuery(allChannelsQuery)
  return (
    <SimpleList
      needs={{ edit: 'settings.edit', remove: 'settings.edit' }}
      title={m.sales_channels()}
      description={m.channels_where_you_sell()}
      noun={m.noun_channel}
      rows={data.items}
      columns={[
        {
          ...nameColumn,
          cell: (channel) => (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="font-medium">{channel.name}</span>
              {channel.website && <Badge>{m.channels_of_the_website()}</Badge>}
            </span>
          ),
        },
        {
          id: 'productCount',
          header: m.channels_active_products(),
          cell: (channel) => (
            <span className="inline-flex items-center gap-3">
              <AreaLink
                needs="products.view"
                to="/products"
                search={{ channelId: channel.id, status: ['active'] }}
                aria-label={m.channels_products_on({
                  count: counted(channel.productCount),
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
      stays={({ website }) => website}
      deleteDescription={m.channels_this_channels_price_list()}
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
      aria-label={m.channels_add_every_active_product_to({ name: channel.name })}
      disabled={publish.isPending}
      onClick={() =>
        publish.mutate(undefined, {
          onSuccess: ({ productCount }) =>
            toast.success(
              m.channels_products_for_sale_on({ count: counted(productCount), name: channel.name }),
            ),
          onError: (error) => toast.error(errorMessage(error)),
        })
      }
    >
      {m.channels_add_all()}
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
      toast.success(m.saved_name({ name }))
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
      title={channel ? m.channels_edit_channel() : m.channels_add_channel()}
      submitLabel={m.save()}
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={m.name()}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
    </FormDialog>
  )
}
