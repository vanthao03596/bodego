import { createResource } from '../../lib/crud/resource'
import { activitySchema } from './model'

/** Who did what. There's only the list: entries can't be opened or changed. */
export const activityResource = createResource({
  key: 'activity',
  path: '/activity',
  schema: activitySchema,
})
