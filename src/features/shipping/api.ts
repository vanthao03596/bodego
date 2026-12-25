import { createResource } from '../../lib/crud/resource'
import { zoneSchema } from './model'
import type { Zone, ZoneInput } from './model'

export const zonesResource = createResource<Zone, ZoneInput, Partial<ZoneInput>>({
  key: 'shipping-zones',
  path: '/shipping-zones',
  schema: zoneSchema,
})

export const allZonesQuery = zonesResource.queries.list({ pageSize: 100 })
