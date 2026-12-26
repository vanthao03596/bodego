import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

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
import { useCanEdit } from '../../lib/auth/auth'
import { formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { errorMessage } from '../../lib/utils'

export const Route = createFileRoute('/_app/channels')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allChannelsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Sales channels') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: ChannelsPage,
})

function ChannelsPage() {
  const { data } = useSuspenseQuery(allChannelsQuery)
  return (
    <SimpleList
      title="Sales channels"
      description="Where you sell. Each product's page says on which channels it is."
      noun="channel"
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: 'Name',
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        {
          id: 'productCount',
          header: 'Active products',
          cell: (channel) => (
            <span className="inline-flex items-center gap-3">
              <Link
                to="/products"
                search={{ channelId: channel.id, status: ['active'] }}
                aria-label={`${formatCount(channel.productCount)} products on ${channel.name}`}
                className="text-blue-600 hover:underline dark:text-blue-400"
              >
                {formatCount(channel.productCount)}
              </Link>
              <PublishAllButton channel={channel} />
            </span>
          ),
        },
      ]}
      remove={channelsResource.mutations.remove}
      deleteDescription="Price lists for this channel no longer apply there. A channel that orders came in through can't be deleted."
      form={(channel, onClose) => <ChannelDialog channel={channel} onClose={onClose} />}
    />
  )
}

function PublishAllButton({ channel }: { channel: Channel }) {
  const publish = useMutation(publishAll(channel.id))
  if (!useCanEdit()) return null
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={`Add all active products to ${channel.name}`}
      disabled={publish.isPending}
      onClick={() =>
        publish.mutate(undefined, {
          onSuccess: ({ productCount }) =>
            toast.success(`${formatCount(productCount)} products are on ${channel.name}.`),
          onError: (error) => toast.error(errorMessage(error)),
        })
      }
    >
      Add all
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
      toast.success(`Saved ${name}.`)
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
      title={channel ? 'Edit channel' : 'New channel'}
      submitLabel="Save"
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label="Name"
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
    </FormDialog>
  )
}
