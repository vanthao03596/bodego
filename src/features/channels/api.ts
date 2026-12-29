import { z } from 'zod'

import { createResource } from '../../lib/crud/resource'
import { m } from '../../lib/text'

const channelSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  /** Active products that are sold there. */
  productCount: z.number().int(),
})
export type Channel = z.infer<typeof channelSchema>

export const channelFormSchema = z.object({
  name: z.string().trim().min(1, m.enter_name()).max(100, m.enter_up_to_100_characters()),
})
type ChannelInput = z.output<typeof channelFormSchema>

export const channelsResource = createResource<Channel, ChannelInput, Partial<ChannelInput>>({
  key: 'channels',
  path: '/channels',
  schema: channelSchema,
})

export const allChannelsQuery = channelsResource.queries.list({ pageSize: 100 })

/** Sells every active product there. */
export const publishAll = (id: number) => channelsResource.action(id, 'publish-all')
