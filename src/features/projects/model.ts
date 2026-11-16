import { z } from 'zod'

/*
 * A project belongs to a user (its owner), so this is the example of one
 * resource referring to another: the API sends the owner joined in, and
 * accepts the owner's id.
 */

export const projectStatuses = ['planned', 'active', 'completed'] as const
export type ProjectStatus = (typeof projectStatuses)[number]

export const projectSortKeys = ['name', 'createdAt'] as const
export type ProjectSortKey = (typeof projectSortKeys)[number]

export const projectSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  status: z.enum(projectStatuses),
  /** The user responsible. Null when nobody is, e.g. after that user was deleted. */
  owner: z.object({ id: z.number().int(), name: z.string() }).nullable(),
  createdAt: z.string(),
})
export type Project = z.infer<typeof projectSchema>
export type ProjectOwner = NonNullable<Project['owner']>

/** What create and update send. The owner goes as an id; the response carries `owner`. */
export const projectInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Enter at least 2 characters.')
    .max(80, 'Keep it under 80 characters.'),
  status: z.enum(projectStatuses),
  ownerId: z.number().int().nullable(),
})
export type ProjectInput = z.output<typeof projectInputSchema>
export type ProjectFormValues = z.input<typeof projectInputSchema>

export const projectStatusLabels: Record<ProjectStatus, string> = {
  planned: 'Planned',
  active: 'Active',
  completed: 'Completed',
}
