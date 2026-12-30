import { z } from 'zod'

import { blockTypes } from '../../../src/features/website/preview'
import type { ToPreview } from '../../../src/features/website/preview'
import { blockSchema, lookSchema } from './shop'

const id = z.number().int()

/** What the panel tells the preview. Anybody's page can send a message to a window. */
export const toPreviewSchema = z.object({
  from: z.literal('panel'),
  look: lookSchema.extend({ logo: z.uuid().nullable() }),
  title: z.string().nullable().default(null),
  blocks: z.array(blockSchema.omit({ shelf: true })),
  chosen: id.nullable(),
  over: id.nullable(),
  slide: z.number(),
  scrolls: z.number(),
  scale: z.number().positive(),
  canAdd: z.boolean(),
  still: z.boolean().default(false),
  texts: z.object({
    names: z.record(z.enum(blockTypes), z.string()),
    add: z.string(),
    nothing: z.string(),
    start: z.string(),
  }),
}) satisfies z.ZodType<ToPreview>
