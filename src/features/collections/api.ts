import { createResource } from '../../lib/crud/resource'
import { collectionRowSchema, collectionSchema } from './model'
import type { Collection, CollectionInput, CollectionRow } from './model'

export const collectionsResource = createResource<
  Collection,
  CollectionInput,
  Partial<CollectionInput>,
  CollectionRow
>({
  key: 'collections',
  path: '/collections',
  schema: collectionSchema,
  row: collectionRowSchema,
})
